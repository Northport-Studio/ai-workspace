/**
 * Items read/write (plan W, W2): lists with filter tokens and group counts, a page by key (old keys redirect), make,
 * change, move to another project (a new number; the old key keeps resolving) and the trash. Every read goes through
 * the caller's projects; an item in a project they cannot open is not found. Items still backed by a container or a
 * task (dual-written, DM12) take their legacy fields from those rows: those fields, the trash and project moves are
 * refused here (409 `legacy_item`) until the switch (DM44), and keep going through /v1/containers and the plan routes.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { Item, ItemCreate, ItemDescriptionVersions, ItemList, ItemLookup, ItemMove, ItemMoveProject, ItemPatch, ItemQuery } from "@yard/shared/contract";
import { itemKey, priorityValue } from "@yard/shared/item";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { refOfEntityKey, repoIdOf } from "@yard/shared/entity";
import { agent, alias, cycle, item, itemLabel, label, objectLink, orgMember, project, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { allocateItemNumber, resolveItem } from "../lib/items/index.ts";
import { descriptionVersions, writeDescription } from "../lib/items/description.ts";
import { moveItem } from "../lib/items/move.ts";
import { itemDetail, itemDto, itemExtras, listItems, projectKeys } from "../lib/items/query.ts";
import { assigneeOfNew, createItem, type ItemRow } from "../lib/items/write.ts";
import { ensureObject, objectRefOfKey } from "../lib/objects.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { publishProject } from "../lib/realtime.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["items"];
const orgParam = z.object({ org: z.string() });
const projectParam = z.object({ project: z.string() });
const idParam = z.object({ id: z.string() });

const orgList = createRoute({ method: "get", path: "/orgs/{org}/items", tags, summary: "Items across the projects the caller can open", request: { params: orgParam, query: ItemQuery }, responses: { 200: jsonRes(ItemList), ...errorResponses } });
const projectList = createRoute({ method: "get", path: "/projects/{project}/items", tags, summary: "A project's items", request: { params: projectParam, query: ItemQuery }, responses: { 200: jsonRes(ItemList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/projects/{project}/items", tags, summary: "Make an item (the next number in the project)", request: { params: projectParam, body: jsonBody(ItemCreate) }, responses: { 200: jsonRes(Item), ...errorResponses } });
const lookup = createRoute({
	method: "get",
	path: "/orgs/{org}/items/{ref}",
	tags,
	summary: "An item by key, id or old key (an old one answers with where it is now)",
	request: { params: z.object({ org: z.string(), ref: z.string() }), query: z.object({ project: z.string().optional() }) },
	responses: { 200: jsonRes(ItemLookup), ...errorResponses },
});
const patch = createRoute({ method: "patch", path: "/items/{id}", tags, summary: "Change an item", request: { params: idParam, body: jsonBody(ItemPatch) }, responses: { 200: jsonRes(Item), ...errorResponses } });
const descriptionHistory = createRoute({ method: "get", path: "/items/{id}/description/versions", tags, summary: "Every saved version of an item's description, newest first", request: { params: idParam }, responses: { 200: jsonRes(ItemDescriptionVersions), ...errorResponses } });
const move = createRoute({ method: "post", path: "/items/{id}/move", tags, summary: "Move an item to a status by hand (never starts or stops an agent)", request: { params: idParam, body: jsonBody(ItemMove) }, responses: { 200: jsonRes(Item), ...errorResponses } });
const moveProject = createRoute({ method: "post", path: "/items/{id}/move-project", tags, summary: "Move an item to another project of the org", request: { params: idParam, body: jsonBody(ItemMoveProject) }, responses: { 200: jsonRes(Item), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/items/{id}", tags, summary: "Put an item in the trash", request: { params: idParam }, responses: { 200: jsonRes(Item), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/items/{id}/restore", tags, summary: "Take an item out of the trash", request: { params: idParam }, responses: { 200: jsonRes(Item), ...errorResponses } });

/** Fields the dual-write (`itemFromLegacy`) takes from the container or task: changed there, not here. */
const LEGACY_FIELDS = ["title", "kind", "assigneeUserId", "milestoneId", "dueOn"] as const;
const legacy = () => new RequestError(409, "legacy_item", "This item still follows its task or container: change it there.");

/** The item and the caller's standing in its project; none at all is a 404, like an item that does not exist. */
export async function itemAccess(c: Context<AppEnv>, db: AppDeps["db"], id: string, need: "view" | "edit") {
	const auth = requireAuth(c);
	const [row] = await db.select().from(item).where(eq(item.id, id));
	const access = row && (await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey));
	if (!row || !access) throw notFound("item_not_found");
	await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
	if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
	return { row, access, auth };
}

/** Still follows its container or task for the person fields: not an item that owns them (`owns_fields`, W4). */
const followsLegacy = (row: ItemRow) => !!(row.taskId || (row.containerId && !row.ownsFields));

export function registerItemRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const itemFor = (c: Context<AppEnv>, id: string, need: "view" | "edit") => itemAccess(c, db, id, need);

	const dto = async (row: ItemRow) => ({ ...itemDto(row, (await projectKeys(db, [row.projectId])).get(row.projectId) ?? null), ...(await itemExtras(db, [row.id])).get(row.id) });

	/** A label set: each label the org's own or the item's project's; another's is not found. */
	const checkLabels = async (row: ItemRow, labelIds: string[] | undefined): Promise<string[] | undefined> => {
		if (labelIds === undefined) return undefined;
		const wanted = [...new Set(labelIds)];
		if (!wanted.length) return wanted;
		const found = await db
			.select({ id: label.id })
			.from(label)
			.where(and(eq(label.orgId, row.orgId), inArray(label.id, wanted), or(isNull(label.projectId), eq(label.projectId, row.projectId))));
		if (found.length !== wanted.length) throw notFound("label_not_found");
		return wanted;
	};

	/** Ids a create or patch points at must be in the same org (and project, for a parent or milestone). */
	const checkRefs = async (row: { orgId: string; projectId: string; id?: string }, body: Partial<ItemCreate>) => {
		if (body.parentId) {
			if (body.parentId === row.id) throw new RequestError(400, "invalid_parent", "An item cannot be its own parent.");
			const [p] = await db.select({ id: item.id, parentId: item.parentId }).from(item).where(and(eq(item.id, body.parentId), eq(item.projectId, row.projectId), isNull(item.deletedAt)));
			if (!p) throw notFound("parent_not_found");
			// No loops: walk up from the new parent.
			for (let at: string | null = p.parentId, hops = 0; at && hops < 50; hops++) {
				if (at === row.id) throw new RequestError(400, "invalid_parent", "That would put the item under itself.");
				const [up] = await db.select({ parentId: item.parentId }).from(item).where(eq(item.id, at));
				at = up?.parentId ?? null;
			}
		}
		if (body.assigneeUserId) {
			const [m] = await db.select({ u: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, row.orgId), eq(orgMember.userId, body.assigneeUserId)));
			if (!m) throw new RequestError(400, "invalid_assignee", "Assign someone in this org.");
		}
		if (body.assigneeAgentId) {
			const [a] = await db.select({ id: agent.id }).from(agent).where(and(eq(agent.id, body.assigneeAgentId), eq(agent.orgId, row.orgId)));
			if (!a) throw notFound("agent_not_found");
		}
		if (body.milestoneId) {
			const [m] = await db.select({ id: cycle.id }).from(cycle).where(and(eq(cycle.id, body.milestoneId), eq(cycle.workspaceId, row.projectId)));
			if (!m) throw notFound("milestone_not_found");
		}
	};

	/**
	 * The repositories an item's box works in: each mounted in the item's project (another's, or none, is not found).
	 * Kept once the box is made: its worktrees are checked out then, so a different set is refused (`item_started`).
	 */
	const checkRepos = async (row: ItemRow, repoIds: string[] | undefined): Promise<string[] | undefined> => {
		if (repoIds === undefined) return undefined;
		const wanted = [...new Set(repoIds)];
		const had = row.repoIds ?? [];
		if (row.containerId && !(wanted.length === had.length && wanted.every((id) => had.includes(id)))) throw new RequestError(409, "item_started", "Its box is made already, with the repositories it had then. A new item can work in others.");
		if (!wanted.length) return wanted;
		const found = await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, row.projectId), inArray(workspaceRepo.repoId, wanted)));
		if (found.length !== wanted.length) throw notFound("repo_not_found");
		return wanted;
	};

	/**
	 * What a new item says it was made from: a key of a kind Yard knows, whose object it can link to. A repository (or
	 * what is in one, at a branch or pull request) must be mounted in the project.
	 */
	const checkFrom = async (projectId: string, from: ItemCreate["from"]) => {
		if (!from) return null;
		const ref = refOfEntityKey(from.key);
		const object = ref && (await objectRefOfKey(db, from.key));
		if (!ref || !object) throw new RequestError(400, "invalid_from", "Say what the item was made from with an entity key, such as a repository at a pull request.");
		const repoId = repoIdOf(ref);
		if (repoId) {
			const [mounted] = await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, projectId), eq(workspaceRepo.repoId, repoId)));
			if (!mounted) throw notFound("repo_not_found");
		}
		return { ...object, title: from.title?.trim() || null };
	};
	const values = (body: Partial<ItemCreate>, repoIds?: string[]) => {
		const out: Partial<typeof item.$inferInsert> = {};
		if (repoIds) out.repoIds = repoIds;
		for (const k of ["title", "kind", "parentId", "assigneeUserId", "assigneeAgentId", "milestoneId", "dueOn"] as const) if (body[k] !== undefined) (out as Record<string, unknown>)[k] = body[k];
		if (body.priority !== undefined) out.priority = priorityValue(body.priority);
		return out;
	};


	const announce = async (row: ItemRow, fields: string[], previousProject?: string) => {
		const keys = await projectKeys(db, [row.projectId, ...(previousProject ? [previousProject] : [])]);
		const key = itemKey(keys.get(row.projectId) ?? null, row.number);
		publishProject(deps.broker, row.projectId, "item.changed", { projectId: row.projectId, itemId: row.id, key, changed: fields, item: itemDto(row, keys.get(row.projectId) ?? null) });
		if (previousProject) publishProject(deps.broker, previousProject, "item.deleted", { projectId: previousProject, itemId: row.id, key, movedTo: row.projectId });
	};

	/** The projects of an org the caller may open, with their keys and names. */
	const openProjects = async (c: Context<AppEnv>, orgId: string, only?: string) => {
		const auth = requireAuth(c);
		const rows = await db
			.select({ id: project.id, key: project.key, name: project.name })
			.from(project)
			.where(and(eq(project.orgId, orgId), only ? eq(project.id, only) : undefined));
		const out: typeof rows = [];
		for (const p of rows) if (await workspaceAccess(db, auth.user.id, p.id, auth.apiKey)) out.push(p);
		return out;
	};

	v1.openapi(orgList, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const projects = await openProjects(c, scope.org.id);
		return c.json(await listItems(db, { orgId: scope.org.id, projects, me: scope.auth.user.id }, c.req.valid("query")), 200);
	});

	v1.openapi(projectList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		const projects = await openProjects(c, scope.org.id, scope.workspace.id);
		return c.json(await listItems(db, { orgId: scope.org.id, projects, me: scope.auth.user.id }, c.req.valid("query")), 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const body = c.req.valid("json");
		await checkRefs({ orgId: scope.org.id, projectId: scope.workspace.id }, body);
		const from = await checkFrom(scope.workspace.id, body.from);
		const key = (await projectKeys(db, [scope.workspace.id])).get(scope.workspace.id) ?? null;
		const { row } = await createItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, { ...values(body), ...assigneeOfNew(scope.auth, body), title: body.title, ...(body.body?.trim() ? { body: body.body } : {}), createdBy: scope.auth.user.id }, (r) => itemDto(r, key));
		// Made from a branch, a pull request or a message: the item links to it, "Started from" on its Linked panel.
		if (from) {
			const itemObject = await ensureObject(db, { kind: "item", refId: row.id, orgId: scope.org.id, projectId: scope.workspace.id, title: row.title });
			const to = await ensureObject(db, { kind: from.kind, refId: from.refId, orgId: scope.org.id, projectId: scope.workspace.id, ...(from.title ? { title: from.title } : {}) });
			await db.insert(objectLink).values({ orgId: scope.org.id, fromObjectId: itemObject, toObjectId: to, relation: "started_from", originObjectId: itemObject, createdBy: scope.auth.user.id }).onConflictDoNothing();
		}
		return c.json(itemDto(row, key), 200);
	});

	v1.openapi(lookup, async (c) => {
		const { org, ref } = c.req.valid("param");
		const scope = await requireOrgMember(c, org);
		const projectId = c.req.valid("query").project ?? null;
		const found = await resolveItem(db, scope.org.id, ref, projectId);
		const access = found && (await workspaceAccess(db, scope.auth.user.id, found.projectId, scope.auth.apiKey));
		if (!found || !access) throw notFound("item_not_found");
		const [row] = await db.select().from(item).where(eq(item.id, found.id));
		if (!row) throw notFound("item_not_found");
		if (found.redirected) {
			const key = itemKey((await projectKeys(db, [row.projectId])).get(row.projectId) ?? null, row.number);
			return c.json({ item: null, redirect: { id: row.id, key } }, 200);
		}
		return c.json({ item: await itemDetail(db, row), redirect: null }, 200);
	});

	v1.openapi(descriptionHistory, async (c) => {
		const { row } = await itemFor(c, c.req.valid("param").id, "view");
		return c.json({ versions: await descriptionVersions(db, row) }, 200);
	});

	v1.openapi(patch, async (c) => {
		const { row, auth } = await itemFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const fields = Object.keys(body).filter((k) => body[k as keyof typeof body] !== undefined);
		if (followsLegacy(row) && fields.some((f) => (LEGACY_FIELDS as readonly string[]).includes(f))) throw legacy();
		if (fields.length === 0) return c.json(await dto(row), 200);
		await checkRefs(row, body);
		const repoIds = await checkRepos(row, body.repoIds);
		const labelIds = await checkLabels(row, body.labelIds);
		// The description is saved first, as its own version (`description.ts`); the other fields follow.
		let current = row;
		if (body.body !== undefined) current = (await writeDescription(db, row, { body: body.body, base: body.bodyVersion, userId: auth.user.id, via: auth.apiKey ? "cli" : "web" })).row;
		if (fields.every((f) => f === "body" || f === "bodyVersion")) {
			if (current !== row) await announce(current, ["body"]);
			return c.json(await dto(current), 200);
		}
		const [next] = await db.transaction(async (tx) => {
			if (labelIds) {
				await tx.delete(itemLabel).where(eq(itemLabel.itemId, row.id));
				if (labelIds.length) await tx.insert(itemLabel).values(labelIds.map((labelId) => ({ itemId: row.id, labelId })));
			}
			return tx.update(item).set({ ...values(body, repoIds), updatedAt: new Date() }).where(eq(item.id, row.id)).returning();
		});
		await announce(next!, fields);
		return c.json(await dto(next!), 200);
	});

	v1.openapi(move, async (c) => {
		const { row, auth } = await itemFor(c, c.req.valid("param").id, "edit");
		if (row.deletedAt) throw new RequestError(409, "item_deleted", "Take the item out of the trash first.");
		const next = await moveItem(deps, row, c.req.valid("json").status, auth.user.id);
		return c.json(await dto(next), 200);
	});

	v1.openapi(moveProject, async (c) => {
		const { row, auth } = await itemFor(c, c.req.valid("param").id, "edit");
		if (row.containerId || row.taskId) throw legacy();
		const target = c.req.valid("json").projectId;
		if (target === row.projectId) return c.json(await dto(row), 200);
		const there = await workspaceAccess(db, auth.user.id, target, auth.apiKey);
		if (!there || there.org.id !== row.orgId) throw notFound("workspace_not_found");
		if (!canEditWorkspace(there.role)) throw new RequestError(403, "forbidden", "You have view-only access to that project.");
		const moved = await db.transaction(async (tx) => {
			const number = await allocateItemNumber(tx as never, target);
			// The old number keeps opening it: `KEY-n` of the old project resolves through this alias (`resolve.ts`).
			await tx.insert(alias).values({ orgId: row.orgId, kind: "item_number", scopeId: row.projectId, oldValue: String(row.number), targetKind: "item", targetId: row.id }).onConflictDoUpdate({ target: [alias.orgId, alias.kind, alias.scopeId, alias.oldValue], set: { targetId: row.id } });
			// Children stay behind in their project; a milestone is a project's own.
			await tx.update(item).set({ parentId: null }).where(eq(item.parentId, row.id));
			const [next] = await tx.update(item).set({ projectId: target, number, parentId: null, milestoneId: null }).where(eq(item.id, row.id)).returning();
			return next!;
		});
		await announce(moved, ["projectId", "number"], row.projectId);
		return c.json(await dto(moved), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await itemFor(c, c.req.valid("param").id, "edit");
		if (row.containerId || row.taskId) throw legacy();
		const [next] = row.deletedAt ? [row] : await db.update(item).set({ deletedAt: new Date() }).where(eq(item.id, row.id)).returning();
		const key = itemKey((await projectKeys(db, [row.projectId])).get(row.projectId) ?? null, row.number);
		publishProject(deps.broker, row.projectId, "item.deleted", { projectId: row.projectId, itemId: row.id, key, movedTo: null });
		return c.json(await dto(next!), 200);
	});

	v1.openapi(restore, async (c) => {
		const { row } = await itemFor(c, c.req.valid("param").id, "edit");
		if (row.containerId || row.taskId) throw legacy();
		if (!row.deletedAt) return c.json(await dto(row), 200);
		// `(project, number)` is unique over the trash too, so the number is still the item's own.
		const [next] = await db.update(item).set({ deletedAt: null }).where(eq(item.id, row.id)).returning();
		await announce(next!, ["deletedAt"]);
		return c.json(await dto(next!), 200);
	});
}
