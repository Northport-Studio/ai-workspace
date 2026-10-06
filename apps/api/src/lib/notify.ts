import type { EmailCategory, Notification } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { notification, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { EMAIL_CATEGORIES } from "./email-preferences.ts";
import { notificationEmail } from "./emails.ts";

export type NotificationRow = typeof notification.$inferSelect;

export const toNotification = (row: NotificationRow): Notification => ({
	id: row.id,
	kind: row.kind,
	title: row.title,
	body: row.body,
	href: row.href,
	readAt: row.readAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
});

/**
 * Tells one person something happened: a stored notification and a live event. With `email`, it is also mailed
 * when that person has the category on (Account → Email); the stored notification never depends on it. A mail
 * that cannot be sent is logged and never fails the action that caused it.
 */
export async function notify(deps: AppDeps, input: { userId: string; workspaceId: string | null; kind: NotificationRow["kind"]; title: string; body: string; href: string; email?: EmailCategory }): Promise<void> {
	const { email, ...values } = input;
	const [row] = await deps.db.insert(notification).values(values).returning();
	if (!row) return;
	deps.broker.publish(`user:${input.userId}`, "notification", toNotification(row));
	if (!email) return;
	try {
		const column = EMAIL_CATEGORIES[email].column;
		const [to] = await deps.db.select({ email: user.email, on: user[column], disabledAt: user.disabledAt }).from(user).where(eq(user.id, input.userId));
		if (!to?.on || to.disabledAt) return;
		await deps.mailer.send({ to: to.email, kind: email === "security" ? "security" : "activity", ...notificationEmail(deps, { userId: input.userId, category: email, title: input.title, body: input.body, href: input.href }) });
	} catch (err) {
		console.error(JSON.stringify({ tag: "notify_email_failed", userId: input.userId, category: email, error: String(err instanceof Error ? err.message : err) }));
	}
}
