import type { Notification } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { notification, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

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
 * Tells one person something happened: a stored notification and a live event.
 * Email only when `email` is set, for account and security notices; activity
 * (input needed, done, errors, comments, conflicts) stays in the app.
 */
export async function notify(deps: AppDeps, input: { userId: string; workspaceId: string | null; kind: NotificationRow["kind"]; title: string; body: string; href: string; email?: boolean }): Promise<void> {
	const { email, ...values } = input;
	const [row] = await deps.db.insert(notification).values(values).returning();
	if (!row) return;
	deps.broker.publish(`user:${input.userId}`, "notification", toNotification(row));
	if (!email) return;
	const [to] = await deps.db.select({ email: user.email }).from(user).where(eq(user.id, input.userId));
	if (to) await deps.mailer.send({ to: to.email, kind: "notify", subject: input.title, text: `${input.body}\n\n${deps.env.PUBLIC_WEB_URL}${input.href}` });
}
