import { RequestError, sha256Hex } from "@yard/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import { adminClaim, auditEvent, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { clientIp } from "../middleware/auth.ts";
import { redactValue } from "@yard/shared/redact";

const CLAIM_TTL_MS = 10 * 60_000;
const CLAIM_TRIES = 5;
/** pg_advisory_xact_lock key that serializes first-admin claims (any fixed bigint no other lock uses). */
const CLAIM_LOCK_KEY = 7_201_644_310;

/** Whether this instance has an admin: someone with the flag. */
export async function hasAdmin(deps: AppDeps): Promise<boolean> {
	const [flagged] = await deps.db.select({ id: user.id }).from(user).where(eq(user.isAdmin, true)).limit(1);
	return !!flagged;
}

const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

/** `button`: IGNORE_INITIAL_ADMIN lets the first person in without a code (local instances, or `force`). */
export function claimMethod(env: AppDeps["env"]): "code" | "button" {
	const ignore = env.IGNORE_INITIAL_ADMIN;
	if (ignore === "force") return "button";
	if (ignore === "1" || ignore === "true") return isLocal(env.PUBLIC_WEB_URL) ? "button" : "code";
	return "code";
}

/**
 * Claiming the first admin. With no admin yet, a signed-in person asks for a
 * code, which the API prints to its console; typing it in proves access to the
 * server, as a runner's setup PIN does. The code is bound to that person,
 * single use, kept hashed, and has five tries. Whoever claims it is the
 * owner: the one person who makes and removes the other admins.
 */
export class AdminClaims {
	constructor(private readonly deps: AppDeps) {}

	/** Boot: say so when the instance has no admin and anyone can become one. */
	async warnAtBoot(): Promise<void> {
		const { env } = this.deps;
		if (!env.IGNORE_INITIAL_ADMIN || (await hasAdmin(this.deps))) return;
		if (claimMethod(env) === "button") console.warn(JSON.stringify({ tag: "admin_claim_open", note: "IGNORE_INITIAL_ADMIN is set: the first signed-in person to press 'Become admin' at /admin becomes the instance admin." }));
		else console.warn(JSON.stringify({ tag: "admin_claim_code_required", note: "IGNORE_INITIAL_ADMIN=1 is ignored because PUBLIC_WEB_URL is not localhost; set IGNORE_INITIAL_ADMIN=force to allow it, or use the code from this console." }));
	}

	async request(userId: string, email: string): Promise<void> {
		const { db } = this.deps;
		if (await hasAdmin(this.deps)) throw new RequestError(409, "claim_closed", "This instance already has an admin.");
		const digits = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => String(b % 10)).join("");
		const code = `${digits.slice(0, 4)}-${digits.slice(4)}`;
		await db.delete(adminClaim).where(eq(adminClaim.userId, userId));
		await db.insert(adminClaim).values({ userId, codeHash: await sha256Hex(code), expiresAt: new Date(Date.now() + CLAIM_TTL_MS) });
		// Deliberately on the console: reading it is the proof (see docs/deploy.md → The first admin).
		console.log(`admin claim code for ${email}: ${code} (expires in 10 minutes)`);
	}

	/** Makes `userId` the admin when the code is right and nobody claimed the instance first. */
	async claim(userId: string, code: string | null): Promise<void> {
		const { db, env } = this.deps;
		if (await hasAdmin(this.deps)) throw new RequestError(409, "claim_closed", "This instance already has an admin.");
		if (claimMethod(env) === "code") {
			const [pending] = await db.select().from(adminClaim).where(and(eq(adminClaim.userId, userId), gt(adminClaim.expiresAt, new Date())));
			if (!pending || pending.tries >= CLAIM_TRIES) throw new RequestError(409, "claim_expired", "Ask for a new code.");
			if (!code || (await sha256Hex(code.trim())) !== pending.codeHash) {
				await db.update(adminClaim).set({ tries: pending.tries + 1 }).where(eq(adminClaim.id, pending.id));
				throw new RequestError(400, "claim_code_wrong", pending.tries + 1 >= CLAIM_TRIES ? "Too many wrong codes. Ask for a new one." : "That is not the code the server printed.");
			}
		}
		// One claim at a time: the advisory lock makes a second claimant wait until the first commits, and under
		// READ COMMITTED its UPDATE then sees the new admin. Without the lock two UPDATEs of different rows both
		// read "no admin yet" and both win. Only the winner's code is used up.
		const won = await db.transaction(async (tx) => {
			await tx.execute(sql`SELECT pg_advisory_xact_lock(${CLAIM_LOCK_KEY})`);
			const rows = await tx
				.update(user)
				.set({ isAdmin: true, isOwner: true, approvedAt: sql`coalesce(${user.approvedAt}, now())` })
				.where(and(eq(user.id, userId), sql`NOT EXISTS (SELECT 1 FROM ${user} u WHERE u.is_admin)`))
				.returning({ id: user.id });
			if (rows.length) await tx.delete(adminClaim).where(eq(adminClaim.userId, userId));
			return rows.length > 0;
		});
		if (!won) throw new RequestError(409, "claim_closed", "Someone else became admin first.");
		await audit(this.deps, null, { actorId: userId, action: "admin.claimed", targetKind: "user", targetId: userId });
	}
}

/** Records what an admin did. The payload is redacted. */
export async function audit(deps: AppDeps, c: Context<AppEnv> | null, entry: { actorId: string | null; action: string; targetKind?: string; targetId?: string; payload?: Record<string, unknown> }): Promise<void> {
	const payload = entry.payload ? (redactValue(entry.payload) as Record<string, unknown>) : null;
	await deps.db.insert(auditEvent).values({ actorId: entry.actorId, action: entry.action, targetKind: entry.targetKind ?? null, targetId: entry.targetId ?? null, payload, ip: c ? clientIp(c) : null });
}
