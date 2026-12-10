import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, isOrgAdmin, notFound, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { Ok, RunnerConnectApproveBody, RunnerConnectPoll, RunnerConnectRequest, RunnerConnectStart, RunnerConnectStartBody, type RunnerConnectRegistration } from "@yard/shared/contract";
import { and, eq, inArray, isNull, lt, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { apiKey, org, orgMember, runner, runnerConnect, workspace, workspaceRunner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { issueSetupToken, newRunnerToken } from "../lib/runner-setup.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";

const CodeParam = z.object({ code: z.string() });
const CONNECT_TTL_MS = 15 * 60_000;
const SECRET_NAME = "runner-connect-tokens";
/** What the CLI key of a connected machine may do: what `yard server connect` asked for by default. */
const CLI_SCOPES = ["read", "write", "runners"];

/**
 * The routes, once per prefix: `/connect` is the one flow (`yard server connect`, Yard for desktop); `/runners/connect` is
 * what older `yard server connect` binaries call. Same handlers, same rows.
 */
function routes(prefix: "/connect" | "/runners/connect") {
	const tags = prefix === "/connect" ? ["connect"] : ["runners"];
	const old = prefix !== "/connect";
	const note = old ? " (older yard server connect; same as /connect)" : "";
	return {
		start: createRoute({ method: "post", path: `${prefix}/start`, tags, summary: `Start connecting a machine: a code to confirm in the browser${note}`, request: { body: jsonBody(RunnerConnectStartBody) }, responses: { 200: jsonRes(RunnerConnectStart), ...errorResponses } }),
		poll: createRoute({ method: "post", path: `${prefix}/poll`, tags, summary: `Whether the person confirmed; the CLI key and the runners' setup tokens, once${note}`, request: { body: jsonBody(z.object({ deviceToken: z.string().min(10) })) }, responses: { 200: jsonRes(RunnerConnectPoll), ...errorResponses } }),
		show: createRoute({ method: "get", path: `${prefix}/{code}`, tags, summary: `A machine waiting to be connected, with the choices the caller has${note}`, request: { params: CodeParam }, responses: { 200: jsonRes(RunnerConnectRequest), ...errorResponses } }),
		approve: createRoute({ method: "post", path: `${prefix}/{code}/approve`, tags, summary: `Connect the machine: its CLI, and as a runner if chosen${note}`, request: { params: CodeParam, body: jsonBody(RunnerConnectApproveBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
		deny: createRoute({ method: "post", path: `${prefix}/{code}/deny`, tags, summary: `Refuse a machine connection${note}`, request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	};
}

/** No 0/O or 1/I/L: the code is read off a screen. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = (): string => {
	const chars = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
	return `${chars.slice(0, 4)}-${chars.slice(4)}`;
};
const normalCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");

type Row = typeof runnerConnect.$inferSelect;
const statusOf = (row: Row): "pending" | "approved" | "denied" | "expired" => (row.deniedAt ? "denied" : row.approvedAt ? "approved" : row.expiresAt < new Date() ? "expired" : "pending");

/** What is sealed until the machine picks it up: the runners' setup tokens and, for `connect`, the CLI key. */
interface Sealed {
	tokens: Record<string, string>;
	key?: string;
}
const unseal = (raw: string): Sealed => {
	const parsed = JSON.parse(raw) as Sealed | Record<string, string>;
	// Rows sealed before `connect` hold the tokens map itself.
	return "tokens" in parsed && typeof parsed.tokens === "object" ? (parsed as Sealed) : { tokens: parsed as Record<string, string> };
};

/**
 * Connecting a machine (docs/runner.md → Connect): `yard server connect`, Yard for desktop's Connect, and older
 * `yard server connect`. A device-code flow: the machine shows a code, the person confirms it in the browser and
 * chooses what the machine may do, and the machine picks up its CLI key and setup tokens once. Nothing to copy.
 */
export function registerRunnerConnectRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter, secrets } = deps;

	const byCode = async (code: string) => {
		const [row] = await db.select().from(runnerConnect).where(eq(runnerConnect.codeHash, await sha256Hex(normalCode(code))));
		if (!row) throw notFound("not_found");
		return row;
	};

	/** Connections nobody finished: the row, any sealed tokens and a CLI key never picked up go. */
	const sweep = async () => {
		for (const row of await db.select().from(runnerConnect).where(lt(runnerConnect.expiresAt, new Date(Date.now() - 5 * 60_000)))) {
			if (row.keyId && !row.pickedUpAt) await db.update(apiKey).set({ revokedAt: new Date() }).where(and(eq(apiKey.id, row.keyId), isNull(apiKey.revokedAt)));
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

	/** The workspaces of the person's organizations they may edit: where they may allow a runner. */
	const editableWorkspaces = async (userId: string, orgIds: string[]) => {
		if (!orgIds.length) return [];
		const rows = await db
			.select({ id: workspace.id, slug: workspace.slug, name: workspace.name, orgId: workspace.orgId })
			.from(workspace)
			.where(and(inArray(workspace.orgId, orgIds), ne(workspace.status, "archived")))
			.orderBy(workspace.name)
			.limit(200);
		const out: typeof rows = [];
		for (const w of rows) {
			const access = await workspaceAccess(db, userId, w.id);
			if (access && canEditWorkspace(access.role)) out.push(w);
		}
		return out;
	};

	for (const r of [routes("/connect"), routes("/runners/connect")]) {
		v1.openapi(r.start, async (c) => {
			await limiter.hit(`runner-connect:${clientIp(c)}`, { max: 30, windowMs: 3600_000 });
			void sweep().catch(() => {});
			const body = c.req.valid("json");
			const code = newCode();
			const deviceToken = randomToken(32);
			const expiresAt = new Date(Date.now() + CONNECT_TTL_MS);
			await db.insert(runnerConnect).values({ codeHash: await sha256Hex(code), deviceTokenHash: await sha256Hex(deviceToken), purpose: body.purpose, machine: body.machine, expiresAt });
			return c.json({ code, deviceToken, verifyUrl: `${env.PUBLIC_WEB_URL}/connect?code=${code}`, interval: 2, expiresAt: expiresAt.toISOString() }, 200);
		});

		v1.openapi(r.poll, async (c) => {
			await limiter.hit(`runner-connect-poll:${clientIp(c)}`, { max: 300, windowMs: 10 * 60_000 });
			const [row] = await db.select().from(runnerConnect).where(eq(runnerConnect.deviceTokenHash, await sha256Hex(c.req.valid("json").deviceToken)));
			if (!row) throw notFound("not_found");
			const status = statusOf(row);
			if (status !== "approved" || row.pickedUpAt) return c.json({ status: row.pickedUpAt ? ("expired" as const) : status }, 200);
			// Picked up once: the row is marked first, so two polls racing cannot both receive the tokens.
			const [claimed] = await db.update(runnerConnect).set({ pickedUpAt: new Date() }).where(and(eq(runnerConnect.id, row.id), isNull(runnerConnect.pickedUpAt))).returning();
			if (!claimed) return c.json({ status: "expired" as const }, 200);
			const raw = await secrets.get("instance", row.id, SECRET_NAME);
			await secrets.delete("instance", row.id, SECRET_NAME);
			if (!raw) return c.json({ status: "expired" as const }, 200);
			const sealed = unseal(raw);
			const registrations: RunnerConnectRegistration[] = (row.registrations ?? []).flatMap((reg) => (sealed.tokens[reg.runnerId] ? [{ ...reg, token: sealed.tokens[reg.runnerId]! }] : []));
			return c.json({ status: "approved" as const, registrations, ...(sealed.key ? { key: sealed.key, keyId: row.keyId ?? undefined } : {}) }, 200);
		});

		v1.openapi(r.show, async (c) => {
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
					workspaces: await editableWorkspaces(auth.user.id, orgs.map((o) => o.id)),
					server: env.PUBLIC_API_URL,
					expiresAt: row.expiresAt.toISOString(),
				},
				200,
			);
		});

		v1.openapi(r.approve, async (c) => {
			const auth = requireAuth(c);
			await limiter.hit(`runner-connect-approve:${auth.user.id}`, { max: 30, windowMs: 3600_000 });
			const row = await byCode(c.req.valid("param").code);
			if (statusOf(row) !== "pending") throw new RequestError(409, "runner_connect_closed", "This connection was already answered or has expired. Start it again on the machine.");
			const body = c.req.valid("json");
			const cli = row.purpose === "connect";
			const makesRunners = !cli || body.runner;
			const personal = makesRunners && row.purpose !== "add" && body.personal;
			const orgIds = makesRunners ? [...new Set(body.orgIds)] : [];
			if (makesRunners && !personal && orgIds.length === 0) throw new RequestError(400, "invalid_request", "Pick at least one: just you, or an organization.");
			// Authorise with the caller: only organizations they administer, resolved from their membership rows.
			const memberships = orgIds.length
				? await db.select({ id: org.id, slug: org.slug, name: org.name, role: orgMember.role }).from(orgMember).innerJoin(org, eq(org.id, orgMember.orgId)).where(eq(orgMember.userId, auth.user.id))
				: [];
			const targets = orgIds.map((id) => {
				const m = memberships.find((o) => o.id === id);
				if (!m) throw notFound("org_not_found");
				if (!isOrgAdmin(m.role)) throw new RequestError(403, "forbidden", `Only owners and admins of ${m.name} can make a machine its computer. Connect it as your own instead: your workspaces in ${m.name} can use it.`);
				return m;
			});
			// Workspaces to allow it in: each one the caller may edit, resolved from the row, never from the request.
			const allowIn: { id: string; orgId: string }[] = [];
			if (makesRunners) {
				for (const id of [...new Set(body.workspaceIds)]) {
					const access = await workspaceAccess(db, auth.user.id, id);
					if (!access) throw notFound("workspace_not_found");
					if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", `You have view-only access to ${access.workspace.name}, so you cannot allow a computer there.`);
					allowIn.push({ id: access.workspace.id, orgId: access.workspace.orgId });
				}
			}
			const base = row.machine.hostname.slice(0, 60) || "My computer";
			const made: NonNullable<Row["registrations"]> = [];
			const sealed: Sealed = { tokens: {} };
			const create = async (values: { scope: "personal" | "org"; orgId: string | null; ownerId?: string; name: string }) => {
				const [r] = await db
					.insert(runner)
					.values({ ...values, tier: "standard", createdBy: auth.user.id, tokenHash: await sha256Hex(newRunnerToken()) })
					.returning({ id: runner.id });
				sealed.tokens[r!.id] = await issueSetupToken(deps, r!.id);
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
			let keyId: string | null = null;
			if (cli) {
				const minted = await deps.mintApiKey({ userId: auth.user.id, name: `yard on ${row.machine.hostname}`, scopes: CLI_SCOPES });
				sealed.key = minted.secret;
				keyId = minted.id;
			}
			await secrets.put("instance", row.id, SECRET_NAME, JSON.stringify(sealed));
			const [done] = await db
				.update(runnerConnect)
				.set({ approvedAt: new Date(), userId: auth.user.id, registrations: made, keyId })
				.where(and(eq(runnerConnect.id, row.id), isNull(runnerConnect.approvedAt), isNull(runnerConnect.deniedAt)))
				.returning();
			if (!done) {
				// Answered in another tab meanwhile: what this one made goes again.
				for (const m of made) await db.delete(runner).where(eq(runner.id, m.runnerId));
				if (keyId) await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, keyId));
				await secrets.delete("instance", row.id, SECRET_NAME);
				throw new RequestError(409, "runner_connect_closed", "This connection was already answered.");
			}
			// The organization's runner in that organization's workspaces; a personal one in any the person chose.
			const allowances = allowIn.flatMap((w) => {
				const fit = made.find((m) => m.scope === "org" && m.orgId === w.orgId) ?? made.find((m) => m.scope === "personal");
				return fit ? [{ workspaceId: w.id, runnerId: fit.runnerId, addedBy: auth.user.id, source: "connect" as const }] : [];
			});
			if (allowances.length) await db.insert(workspaceRunner).values(allowances).onConflictDoNothing();
			await audit(deps, c, {
				actorId: auth.user.id,
				action: "runner.connected",
				targetKind: "runner",
				targetId: made[0]?.runnerId,
				payload: { hostname: row.machine.hostname, purpose: row.purpose, cli, runners: made.map((m) => ({ id: m.runnerId, scope: m.scope, orgId: m.orgId })), workspaces: allowances.map((a) => a.workspaceId) },
			});
			return c.json({ ok: true as const }, 200);
		});

		v1.openapi(r.deny, async (c) => {
			requireAuth(c);
			const row = await byCode(c.req.valid("param").code);
			if (statusOf(row) === "pending") await db.update(runnerConnect).set({ deniedAt: new Date() }).where(eq(runnerConnect.id, row.id));
			return c.json({ ok: true as const }, 200);
		});
	}
}
