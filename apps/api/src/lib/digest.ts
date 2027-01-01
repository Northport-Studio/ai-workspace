/**
 * The email digest (plan O, O11): for someone whose `user.email_digest` is `daily` or `weekly`, `notify` holds the
 * optional mail on the notification row (`digest_category`) instead of sending it; this sends what was held as one
 * email once the period since the last digest (`email_digest_sent_at`) is over. It goes through the same `Mailer` as
 * every other email, and is off where mail does not leave the building (`EMAIL_TRANSPORT=console`): there `notify`
 * holds nothing either.
 *
 * Held rows that were settled meanwhile (someone did what they asked) are dropped, not sent. Someone who turned the
 * digest off, or whose account was disabled, gets their held rows dropped too: the Inbox still has them.
 */
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { notification, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { digestEmail } from "./emails.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** How long between digests; a sweep runs hourly, so each is due an hour early rather than an hour late. */
export const DIGEST_PERIOD_MS = { daily: DAY - HOUR, weekly: 7 * DAY - HOUR } as const;
/** Notifications listed in one digest; the rest are counted. */
export const DIGEST_LIMIT = 20;

export type DigestDeps = Pick<AppDeps, "db" | "mailer" | "env" | "emailKey" | "scheduler">;

export interface DigestSweep {
	sent: number;
	dropped: number;
}

export class DigestSender {
	private timer: (() => void) | null = null;

	constructor(private readonly deps: DigestDeps) {}

	/** Whether digests go out at all: only where mail is really delivered. */
	get on(): boolean {
		return this.deps.mailer.delivers;
	}

	async sweep(now = new Date()): Promise<DigestSweep> {
		const result: DigestSweep = { sent: 0, dropped: 0 };
		if (!this.on) return result;
		const { db } = this.deps;
		const waiting = await db
			.selectDistinct({ id: user.id, email: user.email, digest: user.emailDigest, sentAt: user.emailDigestSentAt, disabledAt: user.disabledAt })
			.from(notification)
			.innerJoin(user, eq(user.id, notification.userId))
			.where(and(isNotNull(notification.digestCategory), isNull(notification.digestedAt)));
		for (const person of waiting) {
			const pending = and(eq(notification.userId, person.id), isNotNull(notification.digestCategory), isNull(notification.digestedAt));
			if (person.digest === "off" || person.disabledAt) {
				const dropped = await db.update(notification).set({ digestedAt: now }).where(pending).returning({ id: notification.id });
				result.dropped += dropped.length;
				continue;
			}
			if (person.sentAt && now.getTime() - person.sentAt.getTime() < DIGEST_PERIOD_MS[person.digest]) continue;
			const rows = await db.select({ id: notification.id, title: notification.title, body: notification.body, href: notification.href, settledAt: notification.settledAt }).from(notification).where(pending).orderBy(asc(notification.createdAt));
			const live = rows.filter((r) => !r.settledAt);
			if (live.length) {
				const listed = live.slice(-DIGEST_LIMIT);
				try {
					await this.deps.mailer.send({ to: person.email, kind: "activity", ...digestEmail(this.deps, { period: person.digest, entries: listed, more: live.length - listed.length }) });
				} catch (err) {
					// Kept for the next sweep.
					console.error(JSON.stringify({ tag: "digest_failed", userId: person.id, error: String(err instanceof Error ? err.message : err) }));
					continue;
				}
				await db.update(user).set({ emailDigestSentAt: now }).where(eq(user.id, person.id));
				result.sent++;
			}
			result.dropped += rows.length - live.length;
			if (rows.length) {
				await db
					.update(notification)
					.set({ digestedAt: now })
					.where(
						inArray(
							notification.id,
							rows.map((r) => r.id),
						),
					);
			}
		}
		if (result.sent && this.deps.env.NODE_ENV !== "test") console.log(JSON.stringify({ tag: "digest_sweep", ...result }));
		return result;
	}

	/** Hourly, on one API process; nothing is scheduled where mail is not configured. */
	start(): void {
		if (this.timer || !this.on) return;
		this.timer = this.deps.scheduler.every("email-digest", HOUR, () => this.sweep(), { firstMs: 60_000 });
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
	}
}

