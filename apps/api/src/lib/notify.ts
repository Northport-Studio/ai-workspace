import type { Notification } from "@horus/shared/contract";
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

/** Tells one person something happened: a stored notification, a live event, and an email. */
export async function notify(deps: AppDeps, input: { userId: string; workspaceId: string | null; kind: NotificationRow["kind"]; title: string; body: string; href: string }): Promise<void> {
	const [row] = await deps.db.insert(notification).values(input).returning();
	if (!row) return;
	deps.broker.publish(`user:${input.userId}`, "notification", toNotification(row));
	const [to] = await deps.db.select({ email: user.email }).from(user).where(eq(user.id, input.userId));
	if (to) await deps.mailer.send({ to: to.email, kind: "notify", subject: input.title, text: `${input.body}\n\n${deps.env.PUBLIC_WEB_URL}${input.href}` });
}
