import { RequestError } from "@yard/shared";
import { and, count, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { authAttempt } from "../db/schema/index.ts";

export interface Limit {
	max: number;
	windowMs: number;
}

/** Sliding-window limiter on the `auth_attempt` table, so it survives restarts and works across instances. */
export class RateLimiter {
	constructor(private readonly db: Db) {}

	async count(key: string, windowMs: number): Promise<number> {
		const since = new Date(Date.now() - windowMs);
		const [row] = await this.db.select({ n: count() }).from(authAttempt).where(and(eq(authAttempt.key, key), gt(authAttempt.at, since)));
		return row?.n ?? 0;
	}

	/** Throws 429 when `key` is at its limit. Does not record an attempt. */
	async check(key: string, limit: Limit): Promise<void> {
		if ((await this.count(key, limit.windowMs)) >= limit.max) throw new RequestError(429, "rate_limited", "Too many attempts. Try again later.");
	}

	async record(key: string): Promise<void> {
		await this.db.insert(authAttempt).values({ key });
	}

	/** Check, then record: for actions where every call counts. */
	async hit(key: string, limit: Limit): Promise<void> {
		await this.check(key, limit);
		await this.record(key);
	}

	async clear(key: string): Promise<void> {
		await this.db.delete(authAttempt).where(eq(authAttempt.key, key));
	}

	async prune(olderThanMs = 24 * 3600_000): Promise<void> {
		await this.db.delete(authAttempt).where(lt(authAttempt.at, new Date(Date.now() - olderThanMs)));
	}
}

export const LIMITS = {
	signin: { max: 5, windowMs: 10 * 60_000 },
	signinIp: { max: 30, windowMs: 10 * 60_000 },
	signupIp: { max: 10, windowMs: 60 * 60_000 },
	verify: { max: 8, windowMs: 10 * 60_000 },
	resend: { max: 4, windowMs: 10 * 60_000 },
	invite: { max: 40, windowMs: 60 * 60_000 },
	invitePreviewIp: { max: 60, windowMs: 10 * 60_000 },
	/** Per person. Generous for real use; they stop a script (or a stolen session) from burning a runner or an agent account. */
	agentLogin: { max: 12, windowMs: 60 * 60_000 },
	chatSend: { max: 120, windowMs: 10 * 60_000 },
	/** Hundreds of projects may be started at once: they wait in the runner's queue (its load gate) rather than load it. */
	containerCreate: { max: 250, windowMs: 60 * 60_000 },
	/** Bulk sub-projects (`POST /v1/containers/{id}/children`): each call counts once, and makes up to 50 unstarted projects. */
	containerBulkCreate: { max: 20, windowMs: 60 * 60_000 },
	screenshot: { max: 120, windowMs: 60 * 60_000 },
	linkPreview: { max: 120, windowMs: 10 * 60_000 },
	/** Each connect checks the key with the service. */
	integrationConnect: { max: 20, windowMs: 60 * 60_000 },
	/** Dictation: one request per recording. */
	transcribe: { max: 240, windowMs: 60 * 60_000 },
	/** Redeeming a one-time machine code (unauthenticated): per address, so codes cannot be guessed. */
	machineCodeRedeem: { max: 10, windowMs: 10 * 60_000 },
} as const satisfies Record<string, Limit>;
