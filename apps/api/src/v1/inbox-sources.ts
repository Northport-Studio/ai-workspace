/**
 * Inbox settings (plan W, W30): sources (a mail address whose provider posts to `/v1/hooks/mail/<token>`), rules
 * (when a message matches, file / own / fold / label / mark read / skip), and folders. Sources and rules are the org
 * admins'; a person makes their own folders, admins the shared ones. Sources hold a token: never with an API key
 * (`lib/api-keys.ts`), and the token is shown once, when it is made or rotated.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, notFound, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { InboxFolder, InboxFolderCreate, InboxFolderList, InboxFolderPatch, InboxRule, InboxRuleCreate, InboxRuleList, InboxRulePatch, InboxRulePreview, InboxRulePreviewResult, InboxRuleTest, InboxRuleTestResult, InboxSource, InboxSourceCreate, InboxSourceList, InboxSourcePatch, Ok } from "@yard/shared/contract";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import type { Db } from "../db/client.ts";
import { inboxEntry, inboxFolder, inboxMessage, inboxRule, inboxSource, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { listInbox } from "../lib/inbox/query.ts";
import { applyRules } from "../lib/inbox/rules.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";

const tags = ["inbox"];
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });

const sources = createRoute({ method: "get", path: "/orgs/{org}/inbox/sources", tags, summary: "The org's inbox sources", request: { params: orgParam }, responses: { 200: jsonRes(InboxSourceList), ...errorResponses } });
const sourceAdd = createRoute({ method: "post", path: "/orgs/{org}/inbox/sources", tags, summary: "Add an inbox source (its webhook URL is in this answer only)", request: { params: orgParam, body: jsonBody(InboxSourceCreate) }, responses: { 200: jsonRes(InboxSource), ...errorResponses } });
const sourcePatch = createRoute({ method: "patch", path: "/inbox/sources/{id}", tags, summary: "Change an inbox source, or rotate its token", request: { params: idParam, body: jsonBody(InboxSourcePatch) }, responses: { 200: jsonRes(InboxSource), ...errorResponses } });
const sourceRemove = createRoute({ method: "delete", path: "/inbox/sources/{id}", tags, summary: "Remove an inbox source (its threads stay)", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rules = createRoute({ method: "get", path: "/orgs/{org}/inbox/rules", tags, summary: "The org's inbox rules, in order", request: { params: orgParam }, responses: { 200: jsonRes(InboxRuleList), ...errorResponses } });
const ruleAdd = createRoute({ method: "post", path: "/orgs/{org}/inbox/rules", tags, summary: "Add an inbox rule", request: { params: orgParam, body: jsonBody(InboxRuleCreate) }, responses: { 200: jsonRes(InboxRule), ...errorResponses } });
const rulePatch = createRoute({ method: "patch", path: "/inbox/rules/{id}", tags, summary: "Change an inbox rule", request: { params: idParam, body: jsonBody(InboxRulePatch) }, responses: { 200: jsonRes(InboxRule), ...errorResponses } });
const ruleRemove = createRoute({ method: "delete", path: "/inbox/rules/{id}", tags, summary: "Delete an inbox rule", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const ruleTest = createRoute({ method: "post", path: "/inbox/rules/test", tags, summary: "Which rules a sample message meets, and what they would do", request: { body: jsonBody(InboxRuleTest) }, responses: { 200: jsonRes(InboxRuleTestResult), ...errorResponses } });
const rulePreview = createRoute({ method: "post", path: "/inbox/rules/preview", tags, summary: "Which of the caller's recent threads the rules (saved or a draft) would catch", request: { body: jsonBody(InboxRulePreview) }, responses: { 200: jsonRes(InboxRulePreviewResult), ...errorResponses } });
const folders = createRoute({ method: "get", path: "/orgs/{org}/inbox/folders", tags, summary: "The caller's folders and the shared ones", request: { params: orgParam }, responses: { 200: jsonRes(InboxFolderList), ...errorResponses } });
const folderAdd = createRoute({ method: "post", path: "/orgs/{org}/inbox/folders", tags, summary: "Make a folder (shared: admins only)", request: { params: orgParam, body: jsonBody(InboxFolderCreate) }, responses: { 200: jsonRes(InboxFolder), ...errorResponses } });
const folderPatch = createRoute({ method: "patch", path: "/inbox/folders/{id}", tags, summary: "Rename or move a folder", request: { params: idParam, body: jsonBody(InboxFolderPatch) }, responses: { 200: jsonRes(InboxFolder), ...errorResponses } });
const folderRemove = createRoute({ method: "delete", path: "/inbox/folders/{id}", tags, summary: "Delete a folder (its threads go back to the inbox)", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

type SourceRow = typeof inboxSource.$inferSelect;
type RuleRow = typeof inboxRule.$inferSelect;
type FolderRow = typeof inboxFolder.$inferSelect;

const newToken = () => `yim_${randomToken(32)}`;

export function registerInboxSourceRoutes(v1: App, deps: AppDeps): void {
	const { db, env } = deps;
	const domain = () => env.INBOUND_MAIL_DOMAIN?.trim().toLowerCase() || null;
	const hookUrl = (token: string) => `${env.PUBLIC_API_URL.replace(/\/$/, "")}/v1/hooks/mail/${token}`;
	const sourceDto = (s: SourceRow, token?: string): InboxSource => ({ id: s.id, orgId: s.orgId, kind: s.kind, name: s.name, address: s.address, projectId: s.projectId, enabled: s.enabled, hookUrl: token ? hookUrl(token) : null, createdAt: s.createdAt.toISOString() });
	const ruleDto = (r: RuleRow): InboxRule => ({ id: r.id, orgId: r.orgId, name: r.name, position: r.position, match: r.match as InboxRule["match"], actions: r.actions, enabled: r.enabled, createdAt: r.createdAt.toISOString() });
	const folderDto = (f: FolderRow): InboxFolder => ({ id: f.id, orgId: f.orgId, userId: f.userId, name: f.name, position: f.position, shared: f.userId === null });

	const addressOf = (raw: string): string => {
		const a = raw.trim().toLowerCase();
		if (a.includes("@")) {
			if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(a)) throw new RequestError(400, "invalid_address", "That is not a mail address.");
			return a;
		}
		if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(a)) throw new RequestError(400, "invalid_address", "Use letters, digits, dots, dashes or underscores.");
		const currentDomain = domain();
		if (!currentDomain) throw new RequestError(400, "inbound_domain_unset", "This server has no INBOUND_MAIL_DOMAIN: give a full forwarding address.");
		return `${a}@${currentDomain}`;
	};
	const sourceRow = async (id: string): Promise<SourceRow> => {
		const [s] = await db.select().from(inboxSource).where(eq(inboxSource.id, id));
		if (!s) throw notFound("source_not_found");
		return s;
	};
	const ruleRow = async (id: string): Promise<RuleRow> => {
		const [r] = await db.select().from(inboxRule).where(eq(inboxRule.id, id));
		if (!r) throw notFound("rule_not_found");
		return r;
	};

	v1.openapi(sources, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const rows = await db.select().from(inboxSource).where(eq(inboxSource.orgId, scope.org.id)).orderBy(asc(inboxSource.createdAt));
		return c.json({ sources: rows.map((s) => sourceDto(s)), domain: domain() }, 200);
	});

	v1.openapi(sourceAdd, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const projectId = body.projectId ? await projectOf(db, scope.org.id, body.projectId) : null;
		if (body.kind === "mail" && !body.address) throw new RequestError(400, "address_required", "A mail source needs an address.");
		const address = body.address ? addressOf(body.address) : null;
		if (address && (await db.select({ id: inboxSource.id }).from(inboxSource).where(eq(inboxSource.address, address))).length) throw new RequestError(409, "address_taken", "Another source already uses that address.");
		const token = newToken();
		const [row] = await db.insert(inboxSource).values({ orgId: scope.org.id, kind: body.kind, name: body.name, address, projectId, tokenHash: await sha256Hex(token), createdBy: scope.auth.user.id }).returning();
		return c.json(sourceDto(row!, token), 200);
	});

	v1.openapi(sourcePatch, async (c) => {
		const row = await sourceRow(c.req.valid("param").id);
		const scope = await requireOrgAdmin(c, row.orgId);
		const body = c.req.valid("json");
		const token = body.rotateToken ? newToken() : undefined;
		const [next] = await db
			.update(inboxSource)
			.set({
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
				...(body.projectId !== undefined ? { projectId: body.projectId ? await projectOf(db, scope.org.id, body.projectId) : null } : {}),
				...(token ? { tokenHash: await sha256Hex(token) } : {}),
			})
			.where(eq(inboxSource.id, row.id))
			.returning();
		return c.json(sourceDto(next!, token), 200);
	});

	v1.openapi(sourceRemove, async (c) => {
		const row = await sourceRow(c.req.valid("param").id);
		await requireOrgAdmin(c, row.orgId);
		await db.delete(inboxSource).where(eq(inboxSource.id, row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rules, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const rows = await db.select().from(inboxRule).where(eq(inboxRule.orgId, scope.org.id)).orderBy(asc(inboxRule.position), asc(inboxRule.createdAt));
		return c.json({ rules: rows.map(ruleDto) }, 200);
	});

	v1.openapi(ruleAdd, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		await checkActions(db, scope.org.id, body.actions);
		const [{ next } = { next: 0 }] = await db.select({ next: sql<number>`coalesce(max(${inboxRule.position}) + 1, 0)::int` }).from(inboxRule).where(eq(inboxRule.orgId, scope.org.id));
		const [row] = await db.insert(inboxRule).values({ orgId: scope.org.id, name: body.name, match: body.match, actions: body.actions, enabled: body.enabled, position: body.position ?? next, createdBy: scope.auth.user.id }).returning();
		return c.json(ruleDto(row!), 200);
	});

	v1.openapi(rulePatch, async (c) => {
		const row = await ruleRow(c.req.valid("param").id);
		await requireOrgAdmin(c, row.orgId);
		const body = c.req.valid("json");
		if (body.actions) await checkActions(db, row.orgId, body.actions);
		const [next] = await db
			.update(inboxRule)
			.set({ ...(body.name !== undefined ? { name: body.name } : {}), ...(body.match ? { match: body.match } : {}), ...(body.actions ? { actions: body.actions } : {}), ...(body.enabled !== undefined ? { enabled: body.enabled } : {}), ...(body.position !== undefined ? { position: body.position } : {}) })
			.where(eq(inboxRule.id, row.id))
			.returning();
		return c.json(ruleDto(next!), 200);
	});

	v1.openapi(ruleRemove, async (c) => {
		const row = await ruleRow(c.req.valid("param").id);
		await requireOrgAdmin(c, row.orgId);
		await db.delete(inboxRule).where(eq(inboxRule.id, row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(ruleTest, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgAdmin(c, body.orgId);
		const list = body.rules
			? body.rules.map((r, i) => ({ id: null, name: r.name, position: r.position ?? i, match: r.match, actions: r.actions, enabled: r.enabled }))
			: await db.select().from(inboxRule).where(eq(inboxRule.orgId, scope.org.id));
		const s = body.sample;
		const { matched, actions } = applyRules(list, { from: s.from, to: s.to ? [s.to] : [], subject: s.subject, source: s.source, hasAttachment: s.hasAttachment, projectId: s.projectId ?? null });
		return c.json({ matched: matched.map((r) => ({ id: r.id, name: r.name, position: r.position })), actions }, 200);
	});

	v1.openapi(rulePreview, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgAdmin(c, body.orgId);
		const list = body.rules
			? body.rules.map((r, i) => ({ id: null, name: r.name, position: r.position ?? i, match: r.match, actions: r.actions, enabled: r.enabled }))
			: await db.select().from(inboxRule).where(eq(inboxRule.orgId, scope.org.id));
		// Only threads the caller can already see: the preview never shows someone else's private mail.
		const { threads } = await listInbox(db, { userId: scope.auth.user.id, key: scope.auth.apiKey }, scope.org.id, { view: "all", limit: body.limit });
		const ids = threads.map((t) => t.id);
		const firsts = new Map<string, typeof inboxMessage.$inferSelect>();
		if (ids.length) {
			const msgs = await db.select().from(inboxMessage).where(inArray(inboxMessage.threadId, ids)).orderBy(asc(inboxMessage.createdAt));
			for (const m of msgs) if (!firsts.has(m.threadId) && m.kind === "mail_in") firsts.set(m.threadId, m);
		}
		const matches = [];
		for (const t of threads) {
			const m = firsts.get(t.id);
			const from = m?.fromAddr ?? "";
			const { matched, actions } = applyRules(list, { from, to: m?.toAddrs ?? [], subject: t.subject, source: t.source, hasAttachment: (m?.attachments.length ?? 0) > 0, projectId: t.projectId });
			if (matched.length) matches.push({ threadId: t.id, subject: t.subject, from: m?.fromName ?? (from || t.source), source: t.source, lastActivityAt: t.lastActivityAt, rules: matched.map((r) => ({ id: r.id, name: r.name, position: r.position })), actions });
		}
		return c.json({ scanned: threads.length, matches }, 200);
	});

	v1.openapi(folders, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select()
			.from(inboxFolder)
			.where(and(eq(inboxFolder.orgId, scope.org.id), or(isNull(inboxFolder.userId), eq(inboxFolder.userId, scope.auth.user.id))))
			.orderBy(asc(inboxFolder.position), asc(inboxFolder.createdAt));
		return c.json({ folders: rows.map(folderDto) }, 200);
	});

	v1.openapi(folderAdd, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (body.shared && !isOrgAdmin(scope.role)) throw new RequestError(403, "forbidden", "Only org admins make shared folders.");
		const [row] = await db.insert(inboxFolder).values({ orgId: scope.org.id, userId: body.shared ? null : scope.auth.user.id, name: body.name }).returning();
		return c.json(folderDto(row!), 200);
	});

	v1.openapi(folderPatch, async (c) => {
		const [row] = await db.select().from(inboxFolder).where(eq(inboxFolder.id, c.req.valid("param").id));
		if (!row) throw notFound("folder_not_found");
		const scope = await requireOrgMember(c, row.orgId);
		if (row.userId ? row.userId !== scope.auth.user.id : !isOrgAdmin(scope.role)) throw row.userId ? notFound("folder_not_found") : new RequestError(403, "forbidden");
		const body = c.req.valid("json");
		const [next] = await db
			.update(inboxFolder)
			.set({ ...(body.name !== undefined ? { name: body.name } : {}), ...(body.position !== undefined ? { position: body.position } : {}) })
			.where(eq(inboxFolder.id, row.id))
			.returning();
		return c.json(folderDto(next!), 200);
	});

	v1.openapi(folderRemove, async (c) => {
		const [row] = await db.select().from(inboxFolder).where(eq(inboxFolder.id, c.req.valid("param").id));
		if (!row) throw notFound("folder_not_found");
		const scope = await requireOrgMember(c, row.orgId);
		if (row.userId ? row.userId !== scope.auth.user.id : !isOrgAdmin(scope.role)) throw row.userId ? notFound("folder_not_found") : new RequestError(403, "forbidden");
		await db.update(inboxEntry).set({ folderId: null }).where(eq(inboxEntry.folderId, row.id));
		await db.delete(inboxFolder).where(eq(inboxFolder.id, row.id));
		return c.json({ ok: true as const }, 200);
	});
}

async function projectOf(db: Db, orgId: string, projectId: string): Promise<string> {
	const [p] = await db.select({ id: project.id }).from(project).where(and(eq(project.id, projectId), eq(project.orgId, orgId)));
	if (!p) throw notFound("workspace_not_found");
	return p.id;
}

async function checkActions(db: Db, orgId: string, actions: { fileIntoProject?: string; folder?: string }): Promise<void> {
	if (actions.fileIntoProject) await projectOf(db, orgId, actions.fileIntoProject);
	if (actions.folder) {
		const [f] = await db.select({ id: inboxFolder.id }).from(inboxFolder).where(and(eq(inboxFolder.id, actions.folder), eq(inboxFolder.orgId, orgId), isNull(inboxFolder.userId)));
		if (!f) throw new RequestError(400, "invalid_folder", "Rules file into shared folders only.");
	}
}
