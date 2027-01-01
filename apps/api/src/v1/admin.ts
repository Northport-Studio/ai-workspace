import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AdminClaimState, AdminRunner, AdminSystem, AdminUser, AuditEventDto, EmailEventDto, Feedback, InstanceSetting, InstanceSettings, Ok, UpdateAdminSignupBody, UpdateAdminUserBody, UpdateInstanceSettingBody } from "@yard/shared/contract";
import { and, count, desc, eq, gt, ilike, isNotNull, isNull, notLike, or, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged } from "../lib/access-changed.ts";
import { adminClaim, apiKey, auditEvent, emailEvent, feedback, org, orgMember, runner, session, setting, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { AdminClaims, audit, claimMethod, hasAdmin } from "../lib/admin.ts";

import { followFeedback } from "../lib/feedback-inbox.ts";
import { PENDING_PREFIX } from "../lib/feedback-to-yard.ts";
import { adminTestEmail, approvedEmail } from "../lib/emails.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";

import { isInstanceAdmin, requireAuth, requireInstanceAdmin } from "../middleware/auth.ts";
import { isPendingApproval, setSignupRequiresApproval, signupRequiresApproval } from "../lib/early-access.ts";
import { listInstanceSettings, updateInstanceSetting } from "../lib/instance-settings.ts";
import { API_VERSION } from "../version.ts";

const tags = ["admin"];
const IdParam = z.object({ id: z.string() });

const claimState = createRoute({ method: "get", path: "/admin/claim", tags, summary: "Whether the instance has an admin yet, and how the first one claims it", responses: { 200: jsonRes(AdminClaimState), ...errorResponses } });
const claimRequest = createRoute({ method: "post", path: "/admin/claim/request", tags, summary: "Print a one-time claim code to the API's console", responses: { 200: jsonRes(Ok), ...errorResponses } });
const claim = createRoute({ method: "post", path: "/admin/claim", tags, summary: "Become the first instance admin with the code from the console", request: { body: jsonBody(z.object({ code: z.string().max(20).optional() })) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const users = createRoute({
	method: "get",
	path: "/admin/users",
	tags,
	summary: "People on this instance; `status=waiting` lists who waits for early access (instance admins)",
	request: { query: z.object({ q: z.string().max(100).optional(), status: z.enum(["waiting"]).optional() }) }, responses: { 200: jsonRes(z.object({ users: z.array(AdminUser) })), ...errorResponses } });
const updateUser = createRoute({ method: "patch", path: "/admin/users/{id}", tags, summary: "Make someone an admin or not (the owner), disable or enable them, let them in to early access (instance admins)", request: { params: IdParam, body: jsonBody(UpdateAdminUserBody) }, responses: { 200: jsonRes(AdminUser), ...errorResponses } });
const endSessions = createRoute({ method: "delete", path: "/admin/users/{id}/sessions", tags, summary: "Sign someone out everywhere and revoke their API keys (instance admins)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

const runners = createRoute({ method: "get", path: "/admin/runners", tags, summary: "Every runner, official and organizations' (instance admins)", responses: { 200: jsonRes(z.object({ runners: z.array(AdminRunner) })), ...errorResponses } });
const UpdateFeedbackBody = z
	.object({ status: z.enum(["new", "seen", "in_progress", "done"]).optional(), archived: z.boolean().optional() })
	.refine((body) => body.status !== undefined || body.archived !== undefined, { message: "Give a status, archived, or both." });
const updateFeedback = createRoute({ method: "patch", path: "/admin/feedback/{id}", tags, summary: "Mark feedback seen or done, or archive it (instance admins)", request: { params: IdParam, body: jsonBody(UpdateFeedbackBody) }, responses: { 200: jsonRes(Feedback.pick({ id: true, status: true, archivedAt: true })), ...errorResponses } });
const emails = createRoute({ method: "get", path: "/admin/email", tags, summary: "Recent emails and failures (instance admins)", responses: { 200: jsonRes(z.object({ transport: z.string(), delivers: z.boolean(), emails: z.array(EmailEventDto) })), ...errorResponses } });
const testEmail = createRoute({ method: "post", path: "/admin/email/test", tags, summary: "Send a test email to yourself (instance admins)", responses: { 200: jsonRes(EmailEventDto.nullable()), ...errorResponses } });
const auditLog = createRoute({ method: "get", path: "/admin/audit", tags, summary: "What instance admins did (instance admins)", responses: { 200: jsonRes(z.object({ events: z.array(AuditEventDto) })), ...errorResponses } });
const instanceSettings = createRoute({ method: "get", path: "/admin/instance-settings", tags, summary: "The instance settings that were environment variables, with where each value comes from (instance admins)", responses: { 200: jsonRes(InstanceSettings), ...errorResponses } });
const updateInstance = createRoute({ method: "put", path: "/admin/instance-settings/{key}", tags, summary: "Set an instance setting (empty: back to the default); refused while the environment sets it (instance admins)", request: { params: z.object({ key: z.string().max(64) }), body: jsonBody(UpdateInstanceSettingBody) }, responses: { 200: jsonRes(InstanceSetting), ...errorResponses } });
const updateSignup = createRoute({ method: "put", path: "/admin/settings/signup", tags, summary: "Turn early access on or off: whether new accounts wait for an admin (instance admins)", request: { body: jsonBody(UpdateAdminSignupBody) }, responses: { 200: jsonRes(UpdateAdminSignupBody), ...errorResponses } });
const system = createRoute({ method: "get", path: "/admin/system", tags, summary: "Version and which settings are configured (instance admins)", responses: { 200: jsonRes(AdminSystem), ...errorResponses } });

/**
 * The instance admin panel. Admins see counts and metadata, never workspace
 * content. Every change goes to the audit log.
 */
export function registerAdminRoutes(v1: App, deps: AppDeps): void {
	const { db, env } = deps;
	const claims = new AdminClaims(deps);
	void claims.warnAtBoot().catch(() => {});

	const toAdminUser = async (row: typeof user.$inferSelect): Promise<z.infer<typeof AdminUser>> => {
		const [s] = await db.select({ n: count() }).from(session).where(and(eq(session.userId, row.id), gt(session.expiresAt, new Date())));
		const [o] = await db.select({ n: count() }).from(orgMember).where(eq(orgMember.userId, row.id));
		return { id: row.id, name: row.name, email: row.email, isAdmin: row.isAdmin, isOwner: row.isOwner, disabled: !!row.disabledAt, approved: !isPendingApproval(row), sessions: s?.n ?? 0, orgs: o?.n ?? 0, createdAt: row.createdAt.toISOString() };
	};

	// The first person on a fresh instance claims it before anyone could let them in, so the claim is open to accounts waiting for early access.
	v1.openapi(claimState, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		return c.json({ open: !(await hasAdmin(deps)), method: claimMethod(env), isAdmin: isInstanceAdmin(auth), isOwner: auth.user.isOwner }, 200);
	});

	v1.openapi(claimRequest, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await deps.limiter.hit(`admin-claim:${auth.user.id}`, { max: 5, windowMs: 3600_000 });
		await claims.request(auth.user.id, auth.user.email);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(claim, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await claims.claim(auth.user.id, c.req.valid("json").code ?? null);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(users, async (c) => {
		requireInstanceAdmin(c);
		const { q: query, status } = c.req.valid("query");
		const q = query?.trim();
		const rows = await db
			.select()
			.from(user)
			.where(
				and(
					q ? or(ilike(user.email, `%${q}%`), ilike(user.name, `%${q}%`)) : undefined,
					status === "waiting" ? and(isNull(user.approvedAt), eq(user.isAdmin, false), eq(user.isOwner, false), isNull(user.disabledAt)) : undefined,
				),
			)
			.orderBy(desc(user.createdAt))
			.limit(200);
		return c.json({ users: await Promise.all(rows.map(toAdminUser)) }, 200);
	});

	v1.openapi(updateUser, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		const body = c.req.valid("json");
		const [row] = await db.select().from(user).where(eq(user.id, id));
		if (!row) throw notFound("not_found");
		// The owner is always an admin, so the instance always has someone to run it.
		if (row.isOwner && (body.isAdmin === false || body.disabled === true)) throw new RequestError(409, "owner_locked", "The owner is always an admin and cannot be disabled.");
		const touchesAdmin = body.isAdmin !== undefined || (row.isAdmin && body.disabled !== undefined);
		if (touchesAdmin && !auth.user.isOwner) throw new RequestError(403, "owner_only", "Only the owner can make or remove admins.");
		if (body.disabled === true && id === auth.user.id) throw new RequestError(409, "cannot_disable_self", "You cannot disable your own account.");
		const [updated] = await db
			.update(user)
			.set({
				...(body.isAdmin !== undefined ? { isAdmin: body.isAdmin } : {}),
				...(body.disabled !== undefined ? { disabledAt: body.disabled ? new Date() : null } : {}),
				...(body.approved && !row.approvedAt ? { approvedAt: new Date() } : {}),
			})
			.where(eq(user.id, id))
			.returning();
		// Disabled: signed out everywhere, API keys included (they stop working anyway; revoked, they stay stopped).
		if (body.disabled === true) {
			await db.delete(session).where(eq(session.userId, id));
			await db.update(apiKey).set({ revokedAt: new Date() }).where(and(eq(apiKey.userId, id), isNull(apiKey.revokedAt)));
			accessChanged(deps.broker, { userId: id, sessions: true });
		}
		await audit(deps, c, { actorId: auth.user.id, action: "user.updated", targetKind: "user", targetId: id, payload: body });
		// Let in to early access: their next request already passes, and they hear it by email (required mail, no opt-out).
		if (body.approved && !row.approvedAt && !updated!.disabledAt) await deps.mailer.send({ to: updated!.email, kind: "notify", ...approvedEmail(deps) });
		return c.json(await toAdminUser(updated!), 200);
	});

	v1.openapi(endSessions, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		const [row] = await db.select({ id: user.id, isAdmin: user.isAdmin }).from(user).where(eq(user.id, id));
		if (!row) throw notFound("not_found");
		if (row.isAdmin && row.id !== auth.user.id && !auth.user.isOwner) throw new RequestError(403, "owner_only", "Only the owner can sign out another admin.");
		// Everywhere means the CLI and scripts too: the person's API keys are revoked with their sessions.
		await db.delete(session).where(eq(session.userId, id));
		await db.update(apiKey).set({ revokedAt: new Date() }).where(and(eq(apiKey.userId, id), isNull(apiKey.revokedAt)));
		accessChanged(deps.broker, { userId: id, sessions: true });
		await audit(deps, c, { actorId: auth.user.id, action: "user.signed_out", targetKind: "user", targetId: id });
		return c.json({ ok: true as const }, 200);
	});


	v1.openapi(runners, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select({ r: runner, orgName: org.name }).from(runner).leftJoin(org, eq(org.id, runner.orgId)).orderBy(runner.scope, runner.createdAt);
		return c.json({ runners: await Promise.all(rows.map(async ({ r, orgName }) => ({ ...(await deps.runnerDto(r)), org: r.orgId ? { id: r.orgId, name: orgName ?? "" } : null }))) }, 200);
	});

	v1.openapi(updateFeedback, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		const { status, archived } = c.req.valid("json");
		const [row] = await db
			.update(feedback)
			.set({ ...(status ? { status } : {}), ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}) })
			.where(eq(feedback.id, id))
			.returning({ id: feedback.id, status: feedback.status, archivedAt: feedback.archivedAt });
		if (!row) throw notFound("not_found");
		await followFeedback(deps, id, { ...(status ? { status } : {}), ...(archived !== undefined ? { archivedAt: row.archivedAt } : {}) }, { id: auth.user.id, name: auth.user.name });
		if (status) await audit(deps, c, { actorId: auth.user.id, action: "feedback.status", targetKind: "feedback", targetId: id, payload: { status } });
		if (archived !== undefined) await audit(deps, c, { actorId: auth.user.id, action: archived ? "feedback.archive" : "feedback.unarchive", targetKind: "feedback", targetId: id });
		return c.json({ ...row, archivedAt: row.archivedAt?.toISOString() ?? null }, 200);
	});

	const toEmail = (e: typeof emailEvent.$inferSelect) => ({ id: e.id, to: e.to, kind: e.kind, subject: e.subject, transport: e.transport, status: e.status, error: e.error, at: e.at.toISOString() });

	v1.openapi(emails, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select().from(emailEvent).orderBy(desc(emailEvent.at)).limit(200);
		return c.json({ transport: env.EMAIL_TRANSPORT, delivers: deps.mailer.delivers, emails: rows.map(toEmail) }, 200);
	});

	v1.openapi(testEmail, async (c) => {
		const auth = requireInstanceAdmin(c);
		await deps.limiter.hit(`admin-test-email:${auth.user.id}`, { max: 10, windowMs: 3600_000 });
		await deps.mailer.send({ to: auth.user.email, kind: "notify", ...adminTestEmail(deps) });
		await audit(deps, c, { actorId: auth.user.id, action: "email.test", targetKind: "user", targetId: auth.user.id });
		const [latest] = await db.select().from(emailEvent).where(eq(emailEvent.to, auth.user.email)).orderBy(desc(emailEvent.at)).limit(1);
		return c.json(latest ? toEmail(latest) : null, 200);
	});

	v1.openapi(auditLog, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select({ e: auditEvent, actor: { id: user.id, name: user.name } }).from(auditEvent).leftJoin(user, eq(user.id, auditEvent.actorId)).orderBy(desc(auditEvent.at)).limit(300);
		return c.json({ events: rows.map(({ e, actor }) => ({ id: e.id, actor: actor?.id ? actor : null, action: e.action, targetKind: e.targetKind, targetId: e.targetId, payload: e.payload ?? null, ip: e.ip, at: e.at.toISOString() })) }, 200);
	});

	v1.openapi(system, async (c) => {
		requireInstanceAdmin(c);
		let migrations = 0;
		try {
			const result = (await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)) as unknown as { rows?: { n: number }[] } | { n: number }[];
			migrations = Number((Array.isArray(result) ? result[0]?.n : result.rows?.[0]?.n) ?? 0);
		} catch {}
		const settings = (await db.select({ key: setting.key, value: setting.value, updatedAt: setting.updatedAt }).from(setting).where(notLike(setting.key, `${PENDING_PREFIX}%`)).orderBy(setting.key)).map((s) => {
			const json = JSON.stringify(s.value) ?? "null";
			return { key: s.key, value: json.length > 200 ? `${json.slice(0, 199)}…` : json, updatedAt: s.updatedAt.toISOString() };
		});
		const people = await db.select({ id: user.id, name: user.name, email: user.email, isOwner: user.isOwner }).from(user).where(or(eq(user.isAdmin, true), eq(user.isOwner, true))).orderBy(desc(user.isOwner), user.name);
		const [claims] = await db.select({ open: sql<number>`count(*) filter (where ${adminClaim.expiresAt} > now())`, last: sql<string | null>`max(${adminClaim.createdAt})` }).from(adminClaim);
		return c.json(
			{
				version: API_VERSION,
				migrations,
				email: { transport: env.EMAIL_TRANSPORT, delivers: deps.mailer.delivers },
				storage: { platformBucket: !!env.S3_BUCKET },
				githubApp: !!env.GITHUB_APP_ID,
				masterKey: env.MASTER_KEY ? ("env" as const) : ("file" as const),
				directTickets: (await db.select({ n: count() }).from(runner).where(isNotNull(runner.directUrl)))[0]!.n > 0,
				signupRequiresApproval: await signupRequiresApproval(deps),
				settings,
				admins: { people, claimMethod: claimMethod(env), openClaims: Number(claims?.open ?? 0), lastClaimAt: claims?.last ? new Date(claims.last).toISOString() : null },
			},
			200,
		);
	});

	v1.openapi(updateSignup, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { requiresApproval } = c.req.valid("json");
		await setSignupRequiresApproval(deps, requiresApproval);
		await audit(deps, c, { actorId: auth.user.id, action: "signup.requires_approval", payload: { requiresApproval } });
		return c.json({ requiresApproval }, 200);
	});

	v1.openapi(instanceSettings, async (c) => {
		requireInstanceAdmin(c);
		return c.json({ settings: await listInstanceSettings(env, db) }, 200);
	});

	v1.openapi(updateInstance, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { key } = c.req.valid("param");
		const { value } = c.req.valid("json");
		await updateInstanceSetting(env, db, key, value);
		// The value is kept out of the audit log: a webhook address can carry a token.
		await audit(deps, c, { actorId: auth.user.id, action: "instance.setting", payload: { key, cleared: !value.trim() } });
		return c.json((await listInstanceSettings(env, db)).find((s) => s.key === key)!, 200);
	});
}
