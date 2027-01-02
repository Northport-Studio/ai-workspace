import type { EmailCategory, Notification, NotificationEvent } from "@yard/shared/contract";
import { and, eq, isNull, sql } from "drizzle-orm";
import { notification, projectOrgId, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { EMAIL_CATEGORIES, emailAllowed, inboxAllowed } from "./email-preferences.ts";
import { notificationEmail } from "./emails.ts";
import { fromNotification, type NotificationAbout, settleSubject } from "./inbox/produce.ts";

export type NotificationRow = typeof notification.$inferSelect;

export const toNotification = (row: NotificationRow): Notification => ({
	id: row.id,
	kind: row.kind,
	title: row.title,
	body: row.body,
	href: row.href,
	readAt: row.readAt?.toISOString() ?? null,
	settledAt: row.settledAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
});

/**
 * What a notification is about, so it can be found again and settled when that thing no longer needs anyone
 * (`settle`). One per cause; informational notifications have none.
 */
export const subjects = {
	containerInput: (containerId: string) => `container-input:${containerId}`,
	containerError: (containerId: string) => `container-error:${containerId}`,
	containerDone: (containerId: string) => `container-done:${containerId}`,
	conflict: (id: string) => `conflict:${id}`,
	deviceChange: (changeId: string) => `device-change:${changeId}`,
	monitor: (kind: string, monitorId: string) => `monitor:${kind}:${monitorId}`,
	domain: (id: string) => `domain:${id}`,
	thread: (id: string) => `thread:${id}`,
	retention: (containerId: string) => `retention:${containerId}`,

};

/**
 * Tells one person something happened: a stored notification and a live event. With `email`, it is also mailed
 * when that person has the category on (Account → Email); the stored notification never depends on it. A mail
 * that cannot be sent is logged and never fails the action that caused it. With `subject`, it replaces that
 * person's earlier unsettled notifications about the same thing (they are settled first). With an email digest on
 * (`user.email_digest`) and mail that leaves the building, optional mail is held on the row for the digest
 * (`digest.ts`) instead; security notices always go at once. `about` is for the Inbox thread: the item it is about, the
 * agent that speaks, and what the agent said in full (Markdown) where `body` is the short form.
 */
export async function notify(deps: AppDeps, input: { userId: string; workspaceId: string | null; kind: NotificationRow["kind"]; title: string; body: string; href: string; email?: EmailCategory; subject?: string; event?: NotificationEvent; about?: NotificationAbout }): Promise<void> {
	const { email, event, about, ...values } = input;
	if (input.subject) await settle(deps, input.subject, { userId: input.userId });
	const [row] = await deps.db.insert(notification).values({ ...values, orgId: values.workspaceId ? projectOrgId(values.workspaceId) : null }).returning();
	if (!row) return;
	deps.broker.publish(`user:${input.userId}`, "notification", toNotification(row));
	// Plan W (W28): the same thing as an Inbox thread; the row above stays for the toasts and the email switches.
	// With an `event`, the person's Notifications table decides (O11).
	if (!event || (await inboxAllowed(deps, input.userId, event))) await fromNotification(deps, { ...values, about });
	if (!email) return;
	try {
		const column = EMAIL_CATEGORIES[email].column;
		const [to] = await deps.db.select({ email: user.email, on: user[column], disabledAt: user.disabledAt, digest: user.emailDigest }).from(user).where(eq(user.id, input.userId));
		if (!to || to.disabledAt || !(event ? await emailAllowed(deps, input.userId, event) : to.on)) return;
		if (email !== "security" && to.digest !== "off" && deps.mailer.delivers) {
			await deps.db.update(notification).set({ digestCategory: email }).where(eq(notification.id, row.id));
			return;
		}
		await deps.mailer.send({ to: to.email, kind: email === "security" ? "security" : "activity", ...notificationEmail(deps, { userId: input.userId, category: email, title: input.title, body: input.body, href: input.href }) });
	} catch (err) {
		console.error(JSON.stringify({ tag: "notify_email_failed", userId: input.userId, category: email, error: String(err instanceof Error ? err.message : err) }));
	}
}

/**
 * The thing notifications about `subject` asked for was done, by anyone: they become read and settled, and each
 * person's open tabs hear `notification.settled`. With `userId`, only that person's. Never throws: a failure is
 * logged and the action that caused it goes on.
 */
export async function settle(deps: AppDeps, subject: string, opts: { userId?: string } = {}): Promise<void> {
	try {
		const now = new Date();
		const where = [eq(notification.subject, subject), isNull(notification.settledAt)];
		if (opts.userId) where.push(eq(notification.userId, opts.userId));
		const rows = await deps.db
			.update(notification)
			.set({ settledAt: now, readAt: sql`coalesce(${notification.readAt}, now())` })
			.where(and(...where))
			.returning({ id: notification.id, userId: notification.userId });
		const byUser = new Map<string, string[]>();
		for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row.id]);
		for (const [userId, ids] of byUser) deps.broker.publish(`user:${userId}`, "notification.settled", { ids, settledAt: now.toISOString() });
		// The Inbox threads about it are settled too (W28); one person's settle leaves the shared thread alone.
		if (!opts.userId) await settleSubject(deps, subject);
	} catch (err) {
		console.error(JSON.stringify({ tag: "notify_settle_failed", subject, error: String(err instanceof Error ? err.message : err) }));
	}
}
