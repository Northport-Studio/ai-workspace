import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, notFound, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { Ok, RunnerConnectApproveBody, RunnerConnectPoll, RunnerConnectRequest, RunnerConnectStart, RunnerConnectStartBody, type RunnerConnectRegistration } from "@yard/shared/contract";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { App } from "../app.ts";
import { org, orgMember, runner, runnerConnect } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { issueSetupToken, newRunnerToken } from "../lib/runner-setup.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";

const tags = ["runners"];
const CodeParam = z.object({ code: z.string() });
const CONNECT_TTL_MS = 15 * 60_000;
const SECRET_NAME = "runner-connect-tokens";

const start = createRoute({ method: "post", path: "/runners/connect/start", tags, summary: "Start connecting a runner: a code to confirm in the browser (Yard for desktop, yard runner connect)", request: { body: jsonBody(RunnerConnectStartBody) }, responses: { 200: jsonRes(RunnerConnectStart), ...errorResponses } });
const poll = createRoute({ method: "post", path: "/runners/connect/poll", tags, summary: "Whether the person confirmed; the runners and their setup tokens, once", request: { body: jsonBody(z.object({ deviceToken: z.string().min(10) })) }, responses: { 200: jsonRes(RunnerConnectPoll), ...errorResponses } });
const show = createRoute({ method: "get", path: "/runners/connect/{code}", tags, summary: "A runner waiting to be connected, with the choices the caller has", request: { params: CodeParam }, responses: { 200: jsonRes(RunnerConnectRequest), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/runners/connect/{code}/approve", tags, summary: "Connect the runner: as the caller's own, and as the runner of organizations they administer", request: { params: CodeParam, body: jsonBody(RunnerConnectApproveBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const deny = createRoute({ method: "post", path: "/runners/connect/{code}/deny", tags, summary: "Refuse a runner connection", request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** No 0/O or 1/I/L: the code is read off a screen. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = (): string => {
	const chars = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
	return `${chars.slice(0, 4)}-${chars.slice(4)}`;
};
const normalCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");

type Row = typeof runnerConnect.$inferSelect;
const statusOf = (row: Row): "pending" | "approved" | "denied" | "expired" => (row.deniedAt ? "denied" : row.approvedAt ? "approved" : row.expiresAt < new Date() ? "expired" : "pending");

/**
 * Connecting a runner (Yard for desktop's "Connect this computer", `yard runner connect`): the device-code flow of
 * `yard login`, ending in runners instead of an API key. Nothing to copy: the setup tokens go from this API to the
 * machine that polls, once.
 */
export function registerRunnerConnectRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter, secrets } = deps;

	const byCode = async (code: string) => {
		const [row] = await db.select().from(runnerConnect).where(eq(runnerConnect.codeHash, await sha256Hex(normalCode(code))));
		if (!row) throw notFound("not_found");
		return row;
	};

	/** Connections nobody finished: the row and any sealed tokens go. Runners approved but never picked up stay listed, unconnected, and can be removed. */
	const sweep = async () => {
		for (const row of await db.select().from(runnerConnect).where(lt(runnerConnect.expiresAt, new Date(Date.now() - 5 * 60_000)))) {
			await secrets.delete("instance", row.id, SECRET_NAME).catch(() => {});
			await db.delete(runnerConnect).where(eq(runnerConnect.id, row.id));
		}
	};

	/** A name not yet used in that scope: `ALEX-PC`, else `ALEX-PC (2)`. */
	const freeName = async (base: string, where: { orgId: string } | { ownerId: string }) => {
		const rows = await db
			.select({ name: runner.name })
			.from(runner)
			.where("orgId" in where ? eq(runner.orgId, where.orgId) : and(eq(runner.scope, "personal"), eq(runner.ownerId, where.ownerId)));
		const taken = new Set(rows.map((r) => r.name));
		for (let n = 1; ; n++) {
			const name = n === 1 ? base : `${base.slice(0, 54)} (${n})`;
			if (!taken.has(name)) return name;
		}
	};

	v1.openapi(start, async (c) => {
		await limiter.hit(`runner-connect:${clientIp(c)}`, { max: 30, windowMs: 3600_000 });
		void sweep().catch(() => {});
		const body = c.req.valid("json");
		const code = newCode();
		const deviceToken = randomToken(32);
		const expiresAt = new Date(Date.now() + CONNECT_TTL_MS);
		await db.insert(runnerConnect).values({ codeHash: await sha256Hex(code), deviceTokenHash: await sha256Hex(deviceToken), purpose: body.purpose, machine: body.machine, expiresAt });
		return c.json({ code, deviceToken, verifyUrl: `${env.PUBLIC_WEB_URL}/connect/runner?code=${code}`, interval: 2, expiresAt: expiresAt.toISOString() }, 200);
	});

	v1.openapi(poll, async (c) => {
		await limiter.hit(`runner-connect-poll:${clientIp(c)}`, { max: 300, windowMs: 10 * 60_000 });
		const [row] = await db.select().from(runnerConnect).where(eq(runnerConnect.deviceTokenHash, await sha256Hex(c.req.valid("json").deviceToken)));
		if (!row) throw notFound("not_found");
		const status = statusOf(row);
		if (status !== "approved" || row.pickedUpAt) return c.json({ status: row.pickedUpAt ? ("expired" as const) : status }, 200);
		// Picked up once: the row is marked first, so two polls racing cannot both receive the tokens.
		const [claimed] = await db.update(runnerConnect).set({ pickedUpAt: new Date() }).where(and(eq(runnerConnect.id, row.id), isNull(runnerConnect.pickedUpAt))).returning();
		if (!claimed) return c.json({ status: "expired" as const }, 200);
		const sealed = await secrets.get("instance", row.id, SECRET_NAME);
		await secrets.delete("instance", row.id, SECRET_NAME);
		if (!sealed) return c.json({ status: "expired" as const }, 200);
		const tokens = JSON.parse(sealed) as Record<string, string>;
		const registrations: RunnerConnectRegistration[] = (row.registrations ?? []).flatMap((r) => (tokens[r.runnerId] ? [{ ...r, token: tokens[r.runnerId]! }] : []));
		return c.json({ status: "approved" as const, registrations }, 200);
	});

	v1.openapi(show, async (c) => {
		const auth = requireAuth(c);
		const row = await byCode(c.req.valid("param").code);
		const orgs = await db
			.select({ id: org.id, slug: org.slug, name: org.name, role: orgMember.role })
			.from(orgMember)
			.innerJoin(org, eq(org.id, orgMember.orgId))
			.where(eq(orgMember.userId, auth.user.id))
			.orderBy(org.name);
		return c.json(
			{
				code: normalCode(c.req.valid("param").code),
				status: statusOf(row),
				purpose: row.purpose,
				machine: row.machine as z.infer<typeof RunnerConnectRequest>["machine"],
				orgs: orgs.map((o) => ({ ...o, canShare: isOrgAdmin(o.role) })),
				expiresAt: row.expiresAt.toISOString(),
			},
			200,
		);
	});

	v1.openapi(approve, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`runner-connect-approve:${auth.user.id}`, { max: 30, windowMs: 3600_000 });
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) !== "pending") throw new RequestError(409, "runner_connect_closed", "This connection was already answered or has expired. Start it again on the machine.");
		const body = c.req.valid("json");
		const personal = row.purpose === "setup" && body.personal;
		const orgIds = [...new Set(body.orgIds)];
		if (!personal && orgIds.length === 0) throw new RequestError(400, "invalid_request", "Pick at least one organization.");
		// Authorise with the caller: only organizations they administer, resolved from their membership rows.
		const memberships = orgIds.length
			? await db.select({ id: org.id, slug: org.slug, name: org.name, role: orgMember.role }).from(orgMember).innerJoin(org, eq(org.id, orgMember.orgId)).where(eq(orgMember.userId, auth.user.id))
			: [];
		const targets = orgIds.map((id) => {
			const m = memberships.find((o) => o.id === id);
			if (!m) throw notFound("org_not_found");
			if (!isOrgAdmin(m.role)) throw new RequestError(403, "forbidden", `Only owners and admins of ${m.name} can make a machine its runner. Connect it as your own instead: your workspaces in ${m.name} can use it.`);
			return m;
		});
		const base = row.machine.hostname.slice(0, 60) || "My computer";
		const made: NonNullable<Row["registrations"]> = [];
		const tokens: Record<string, string> = {};
		const create = async (values: { scope: "personal" | "org"; orgId: string | null; ownerId?: string; name: string }) => {
			const [r] = await db
				.insert(runner)
				.values({ ...values, tier: "standard", createdBy: auth.user.id, tokenHash: await sha256Hex(newRunnerToken()) })
				.returning({ id: runner.id });
			tokens[r!.id] = await issueSetupToken(deps, r!.id);
			return r!.id;
		};
		if (personal) {
			const name = await freeName(base, { ownerId: auth.user.id });
			made.push({ runnerId: await create({ scope: "personal", orgId: null, ownerId: auth.user.id, name }), name, scope: "personal", orgId: null, orgSlug: null, orgName: null });
		}
		for (const t of targets) {
			const name = await freeName(base, { orgId: t.id });
			made.push({ runnerId: await create({ scope: "org", orgId: t.id, name }), name, scope: "org", orgId: t.id, orgSlug: t.slug, orgName: t.name });
		}
		await secrets.put("instance", row.id, SECRET_NAME, JSON.stringify(tokens));
		const [done] = await db
			.update(runnerConnect)
			.set({ approvedAt: new Date(), userId: auth.user.id, registrations: made })
			.where(and(eq(runnerConnect.id, row.id), isNull(runnerConnect.approvedAt), isNull(runnerConnect.deniedAt)))
			.returning();
		if (!done) {
			// Answered in another tab meanwhile: what this one made goes again.
			for (const m of made) await db.delete(runner).where(eq(runner.id, m.runnerId));
			await secrets.delete("instance", row.id, SECRET_NAME);
			throw new RequestError(409, "runner_connect_closed", "This connection was already answered.");
		}
		await audit(deps, c, { actorId: auth.user.id, action: "runner.connected", targetKind: "runner", targetId: made[0]?.runnerId, payload: { hostname: row.machine.hostname, purpose: row.purpose, runners: made.map((m) => ({ id: m.runnerId, scope: m.scope, orgId: m.orgId })) } });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(deny, async (c) => {
		requireAuth(c);
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) === "pending") await db.update(runnerConnect).set({ deniedAt: new Date() }).where(eq(runnerConnect.id, row.id));
		return c.json({ ok: true as const }, 200);
	});
}
