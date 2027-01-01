/**
 * Mods, step 2 (plan 04, "Webhooks"): a mod system with `on: [webhook]` gets an address, `/v1/hooks/<id>`, that a
 * service posts to. The signature is checked over the raw body (an HMAC header, Stripe's `t=…,v1=…`, or Jira's JWT),
 * the body (1 MB at most) is kept as an event in `event_outbox`, the service gets its 200 at once, and the system runs
 * after with the body as `$event`. A refused call is counted on the webhook, for Report broken. Any event can be
 * replayed from the mod's Webhooks tab.
 *
 * The signing secret is Yard's own (it makes one) or the service's (Stripe's `whsec_…`, pasted). It is kept under the
 * master key in instance scope (`mod-hook:<id>`): the API itself must check each call as it comes, before any
 * computer is involved, so it cannot be sealed to the org's vault like the mod's other secrets.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { RequestError } from "@yard/shared";
import type { ModWebhookDto, ModWebhookEvent } from "@yard/shared/contract";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { eventOutbox, modInstall, modWebhook, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { findMod, foldedInto, getKv, isOn, installsOf, setKv } from "./catalog.ts";
import { runModSystem, type RunDeps } from "./runner.ts";

export const WEBHOOK_EVENT = "webhook.received" as const;
export const HOOK_ENTITY_KIND = "mod.webhook";
export const MAX_HOOK_BODY = 1024 * 1024;
const STRIPE_TOLERANCE_S = 300;
const MAX_ATTEMPTS = 5;

type HookRow = typeof modWebhook.$inferSelect;
type Verify = HookRow["verify"];

const secretName = (id: string) => `mod-hook:${id}`;
export const hookUrl = (env: Pick<AppDeps["env"], "PUBLIC_API_URL">, id: string) => `${env.PUBLIC_API_URL.replace(/\/+$/, "")}/v1/hooks/${id}`;
const newHookId = () => `hk_${randomBytes(18).toString("base64url")}`;
const newSecret = () => `ysec_${randomBytes(24).toString("base64url")}`;

const sameText = (a: string, b: string) => {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
};

/** The verdict on one call: null when it is genuine, else why not (kept on the webhook and shown). */
export function checkSignature(verify: Verify, header: string | null, secret: string | null, raw: string, headers: (name: string) => string | undefined, url: URL, now = Date.now()): string | null {
	if (verify === "none") return null;
	if (!secret) return "The webhook has no secret: make a new one on the mod's Webhooks tab";
	switch (verify) {
		case "hmac-sha256": {
			const given = headers(header ?? "x-hub-signature-256") ?? headers("x-signature") ?? null;
			if (!given) return `No signature: the ${header ?? "X-Hub-Signature-256"} header is missing`;
			const value = given.replace(/^sha256=/i, "").trim();
			const mac = createHmac("sha256", secret).update(raw);
			const digest = mac.digest();
			if (sameText(value.toLowerCase(), digest.toString("hex")) || sameText(value, digest.toString("base64"))) return null;
			return "The signature does not match: the service signs with another secret";
		}
		case "stripe-signature": {
			const given = headers(header ?? "stripe-signature");
			if (!given) return "No Stripe-Signature header";
			const parts = Object.fromEntries(given.split(",").map((p) => p.split("=", 2) as [string, string]));
			const t = Number(parts.t);
			if (!Number.isFinite(t)) return "The Stripe-Signature header has no time";
			if (Math.abs(now / 1000 - t) > STRIPE_TOLERANCE_S) return "The signature is too old (more than 5 minutes): a replay, or the clocks differ";
			const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
			const sigs = given.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
			return sigs.some((s) => sameText(s, expected)) ? null : "The signature does not match: the service signs with another secret";
		}
		case "jira-jwt": {
			const auth = headers("authorization") ?? "";
			const token = auth.replace(/^JWT\s+/i, "").trim() || url.searchParams.get("jwt") || "";
			const [h, p, s] = token.split(".");
			if (!h || !p || !s) return "No token: Jira sends one in Authorization: JWT …";
			let head: { alg?: string };
			let claims: { exp?: number };
			try {
				head = JSON.parse(Buffer.from(h, "base64url").toString());
				claims = JSON.parse(Buffer.from(p, "base64url").toString());
			} catch {
				return "The token does not parse";
			}
			if (head.alg !== "HS256") return "The token is not HS256";
			const expected = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
			if (!sameText(s, expected)) return "The token's signature does not match: Jira signs with another secret";
			if (typeof claims.exp === "number" && claims.exp * 1000 < now) return "The token has expired";
			return null;
		}
	}
}

export function webhookDto(env: Pick<AppDeps["env"], "PUBLIC_API_URL">, row: HookRow, hasSecret: boolean): ModWebhookDto {
	return {
		id: row.id,
		system: row.system,
		url: hookUrl(env, row.id),
		verify: row.verify,
		header: row.header,
		hasSecret,
		scope: row.scope,
		lastAt: row.lastAt?.toISOString() ?? null,
		failCount: row.failCount,
		lastError: row.lastError,
		createdAt: row.createdAt.toISOString(),
	};
}

export async function webhooksOf(db: Db, orgId: string, modId: string): Promise<HookRow[]> {
	return db.select().from(modWebhook).where(and(eq(modWebhook.orgId, orgId), eq(modWebhook.modId, modId))).orderBy(asc(modWebhook.createdAt));
}

export async function webhookRow(db: Db, orgId: string, modId: string, id: string): Promise<HookRow> {
	const [row] = await db.select().from(modWebhook).where(and(eq(modWebhook.id, id), eq(modWebhook.orgId, orgId), eq(modWebhook.modId, modId)));
	if (!row) throw new RequestError(404, "webhook_not_found", "No such webhook");
	return row;
}

export const hasHookSecret = async (deps: Pick<AppDeps, "secrets">, id: string) => (await deps.secrets.get("instance", id, secretName(id))) !== null;

/**
 * Makes a webhook for one of a mod's systems. Its secret is Yard's own unless the service makes it (Stripe: pasted);
 * it is shown once, here. `none` (no check at all) only for a person's own.
 */
export async function createWebhook(
	deps: Pick<AppDeps, "db" | "secrets">,
	input: { orgId: string; workspaceId: string; userId: string; modId: string; system: string; scope: "org" | "workspace" | "user"; verify: Verify; header: string | null; secret?: string | null },
): Promise<{ row: HookRow; secret: string | null }> {
	if (input.verify === "none" && input.scope !== "user") throw new RequestError(400, "webhook_unsigned", "An unsigned webhook is only allowed for a person's own install");
	const id = newHookId();
	const secret = input.verify === "none" ? null : input.secret?.trim() || newSecret();
	const [row] = await deps.db
		.insert(modWebhook)
		.values({ id, orgId: input.orgId, modId: input.modId, system: input.system, scope: input.scope, workspaceId: input.scope === "org" ? null : input.workspaceId, verify: input.verify, header: input.header, createdBy: input.userId })
		.returning();
	if (secret) await deps.secrets.put("instance", id, secretName(id), secret);
	return { row: row!, secret };
}

export async function rotateWebhookSecret(deps: Pick<AppDeps, "db" | "secrets">, row: HookRow, pasted?: string | null): Promise<string> {
	if (row.verify === "none") throw new RequestError(400, "webhook_unsigned", "This webhook is not signed");
	const secret = pasted?.trim() || newSecret();
	await deps.secrets.put("instance", row.id, secretName(row.id), secret);
	await deps.db.update(modWebhook).set({ failCount: 0, lastError: null }).where(eq(modWebhook.id, row.id));
	return secret;
}

export async function deleteWebhook(deps: Pick<AppDeps, "db" | "secrets">, row: HookRow): Promise<void> {
	await deps.secrets.delete("instance", row.id, secretName(row.id));
	await deps.db.delete(eventOutbox).where(and(eq(eventOutbox.entityKind, HOOK_ENTITY_KIND), eq(eventOutbox.entityId, row.id)));
	await deps.db.delete(modWebhook).where(eq(modWebhook.id, row.id));
}

const headerSubset = (headers: (name: string) => string | undefined) => {
	const out: Record<string, string> = {};
	for (const name of ["content-type", "user-agent", "x-github-event", "x-atlassian-webhook-identifier", "x-event-key", "x-request-id"]) {
		const v = headers(name);
		if (v) out[name] = v.slice(0, 300);
	}
	return out;
};

/**
 * One call to `/v1/hooks/<id>`: checks it and keeps it. Answers what the route sends back. A refusal is counted on the
 * webhook (`failCount`, `lastError`); the body of a refused call is not kept.
 */
export async function receiveWebhook(deps: Pick<AppDeps, "db" | "secrets">, id: string, raw: string, headers: (name: string) => string | undefined, url: URL): Promise<{ status: 200 | 401 | 404 | 413; error?: string; eventId?: number }> {
	const [row] = await deps.db.select().from(modWebhook).where(eq(modWebhook.id, id));
	if (!row) return { status: 404, error: "No such webhook" };
	if (Buffer.byteLength(raw) > MAX_HOOK_BODY) {
		await deps.db.update(modWebhook).set({ failCount: sql`${modWebhook.failCount} + 1`, lastError: "The body was over 1 MB" }).where(eq(modWebhook.id, id));
		return { status: 413, error: "The body is over 1 MB" };
	}
	const secret = row.verify === "none" ? null : await deps.secrets.get("instance", id, secretName(id));
	const refused = checkSignature(row.verify, row.header, secret, raw, headers, url);
	if (refused) {
		await deps.db.update(modWebhook).set({ failCount: sql`${modWebhook.failCount} + 1`, lastError: refused, lastAt: new Date() }).where(eq(modWebhook.id, id));
		console.warn(JSON.stringify({ tag: "mod_webhook_refused", hook: id, mod: row.modId, reason: refused }));
		return { status: 401, error: refused };
	}
	const [event] = await deps.db
		.insert(eventOutbox)
		.values({ orgId: row.orgId, workspaceId: row.workspaceId, entityId: id, entityKind: HOOK_ENTITY_KIND, kind: WEBHOOK_EVENT, payload: { body: raw, headers: headerSubset(headers), size: Buffer.byteLength(raw) } })
		.returning({ id: eventOutbox.id });
	await deps.db.update(modWebhook).set({ lastAt: new Date(), failCount: 0, lastError: null }).where(eq(modWebhook.id, id));
	return { status: 200, eventId: event!.id };
}

type EventRow = typeof eventOutbox.$inferSelect;
type HookPayload = { body: string; headers?: Record<string, string>; size?: number; runId?: string };

/** Where a webhook's system runs: its workspace, or (an org webhook) every workspace where the mod is on. */
async function placesOf(db: Db, row: HookRow): Promise<string[]> {
	if (row.workspaceId) return [row.workspaceId];
	const rows = await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.orgId, row.orgId));
	return rows.map((r) => r.id);
}

/** Runs the system of one kept event, once per workspace it belongs to; marks the event done, failed or dead. */
export async function processWebhookEvent(deps: RunDeps, event: EventRow): Promise<void> {
	const [hook] = await deps.db.select().from(modWebhook).where(eq(modWebhook.id, event.entityId));
	if (!hook) {
		await deps.db.update(eventOutbox).set({ deadAt: new Date(), lastError: "The webhook was deleted" }).where(eq(eventOutbox.id, event.id));
		return;
	}
	const payload = (event.payload ?? { body: "" }) as HookPayload;
	let body: unknown = payload.body;
	try {
		body = JSON.parse(payload.body);
	} catch {
		// A form or text body stays text.
	}
	const by = hook.createdBy ?? `mod:${hook.modId}`;
	const errors: string[] = [];
	let runId: string | undefined;
	const installs = await installsOf(deps.db, hook.orgId, hook.modId);
	for (const workspaceId of await placesOf(deps.db, hook)) {
		const place = { orgId: hook.orgId, workspaceId, userId: hook.createdBy ?? "", projectId: null };
		const entry = await findMod(deps.db, place, hook.modId).catch(() => null);
		if (!entry || !isOn(entry, installs, place)) {
			if (hook.workspaceId) errors.push(`${hook.modId} is off here`);
			continue;
		}
		const result = await runModSystem(deps, { place, by, entry, system: hook.system, trigger: "webhook", args: {}, scope: { $event: body, $headers: payload.headers ?? {} } });
		runId = result.runId;
		if (result.status === "failed") errors.push(result.error ?? "failed");
	}
	const attempts = event.attempts + 1;
	if (!errors.length) {
		await deps.db.update(eventOutbox).set({ deliveredAt: new Date(), attempts, lastError: null, payload: { ...payload, runId } }).where(eq(eventOutbox.id, event.id));
		return;
	}
	await deps.db
		.update(eventOutbox)
		.set({ attempts, lastError: errors.join("\n").slice(0, 4000), payload: { ...payload, runId }, ...(attempts >= MAX_ATTEMPTS ? { deadAt: new Date() } : {}) })
		.where(eq(eventOutbox.id, event.id));
}

/** Pending webhook events, oldest first, each tried again after a wait that grows with its attempts. */
export async function processPendingWebhooks(deps: RunDeps, limit = 50): Promise<number> {
	const rows = await deps.db
		.select()
		.from(eventOutbox)
		.where(and(eq(eventOutbox.kind, WEBHOOK_EVENT), isNull(eventOutbox.deliveredAt), isNull(eventOutbox.deadAt)))
		.orderBy(asc(eventOutbox.id))
		.limit(limit);
	let done = 0;
	for (const row of rows) {
		// 0, 30 s, 2 min, 8 min, 32 min after it came.
		const wait = row.attempts ? 30_000 * 4 ** (row.attempts - 1) : 0;
		if (row.createdAt.getTime() + wait > Date.now()) continue;
		await processWebhookEvent(deps, row).catch((err: unknown) => console.error(JSON.stringify({ tag: "mod_webhook_failed", event: row.id, error: String(err) })));
		done++;
	}
	return done;
}

/** Sends a kept event through again: as new, its attempts reset. */
export async function replayWebhookEvent(deps: RunDeps, hook: HookRow, eventId: number): Promise<void> {
	const [row] = await deps.db.select().from(eventOutbox).where(and(eq(eventOutbox.id, eventId), eq(eventOutbox.entityKind, HOOK_ENTITY_KIND), eq(eventOutbox.entityId, hook.id)));
	if (!row) throw new RequestError(404, "event_not_found", "No such event");
	const [fresh] = await deps.db.update(eventOutbox).set({ deliveredAt: null, deadAt: null, attempts: 0, lastError: null }).where(eq(eventOutbox.id, eventId)).returning();
	await processWebhookEvent(deps, fresh!);
}

export async function webhookEvents(db: Db, hookId: string, limit = 50): Promise<ModWebhookEvent[]> {
	const rows = await db
		.select()
		.from(eventOutbox)
		.where(and(eq(eventOutbox.entityKind, HOOK_ENTITY_KIND), eq(eventOutbox.entityId, hookId)))
		.orderBy(desc(eventOutbox.id))
		.limit(limit);
	return rows.map((row) => {
		const payload = (row.payload ?? { body: "" }) as HookPayload;
		return {
			id: String(row.id),
			at: row.createdAt.toISOString(),
			status: row.deadAt ? "dead" : row.deliveredAt ? "done" : row.attempts > 0 ? "failed" : "pending",
			attempts: row.attempts,
			error: row.lastError,
			size: payload.size ?? payload.body.length,
			preview: payload.body.slice(0, 400),
			runId: payload.runId ?? null,
		};
	});
}

/** `every 10 min` → 600 000 ms; null for `webhook` and `manual`. */
export function everyMs(on: string): number | null {
	const m = /^every (\d{1,4}) (min|h)$/.exec(on);
	if (!m) return null;
	return Number(m[1]) * (m[2] === "h" ? 3_600_000 : 60_000);
}

const lastRunKey = (system: string) => `$last_run:${system}`;

/**
 * Systems on a schedule (`on: ["every 10 min"]`): for each org or workspace install that is on, each workspace it
 * covers runs the system when its last run is older than its period. A person's or a project's install never runs on
 * its own: there is no one to run it as.
 */
export async function runDueSchedules(deps: RunDeps, now = Date.now()): Promise<number> {
	const installs = await deps.db.select().from(modInstall).where(eq(modInstall.enabled, true));
	let ran = 0;
	for (const install of installs) {
		if (install.scope !== "org" && install.scope !== "workspace") continue;
		const workspaces = install.scope === "workspace" ? [install.scopeId] : (await deps.db.select({ id: workspace.id }).from(workspace).where(eq(workspace.orgId, install.orgId))).map((w) => w.id);
		for (const workspaceId of workspaces) {
			const place = { orgId: install.orgId, workspaceId, userId: install.installedBy ?? "", projectId: null };
			const entry = await findMod(deps.db, place, install.modId).catch(() => null);
			// A folded mod's systems stop (plan O59): the core app it went to does that work now.
			if (!entry || foldedInto(entry, [install])) continue;
			const systems = entry.checked.manifest?.systems ?? {};
			for (const [name, def] of Object.entries(systems)) {
				const period = Math.min(...def.on.map(everyMs).filter((n): n is number => n !== null));
				if (!Number.isFinite(period)) continue;
				const kv = { orgId: install.orgId, modId: install.modId, scope: "org" as const, userId: place.userId };
				const key = `${lastRunKey(name)}:${workspaceId}`;
				const last = await getKv(deps.db, kv, key);
				if (last && typeof last.value === "string" && Date.parse(last.value) + period > now) continue;
				await setKv(deps.db, kv, key, new Date(now).toISOString());
				await runModSystem(deps, { place, by: install.installedBy ?? `mod:${install.modId}`, entry, system: name, trigger: `every ${Math.round(period / 60_000)} min`, args: {} }).catch((err: unknown) =>
					console.error(JSON.stringify({ tag: "mod_schedule_failed", mod: install.modId, system: name, error: String(err) })),
				);
				ran++;
			}
		}
	}
	return ran;
}

/** Webhook events and schedules, on one API node, every 15 s. */
export function startModWorker(deps: RunDeps & Pick<AppDeps, "scheduler">): void {
	const pass = async () => {
		await processPendingWebhooks(deps);
		await runDueSchedules(deps);
	};
	deps.scheduler.every("mod-worker", 15_000, pass);
}
