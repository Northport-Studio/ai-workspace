import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { ComponentTypeList, CreateStoredEntity, EmbeddedEntity, EmbedStoredEntity, SearchResults, SetStoredComponent, StoredComponent, StoredEntity, StoredEntityList } from "@yard/shared/contract";
import { registeredComponentTypes } from "@yard/shared/entity";
import { z as zod } from "zod";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { adaptedId, entityAdapter, entityAdapters, type EntityAdapter } from "../lib/entities/adapters.ts";
import { createEntity, deleteEntity, embedEntity, entityRow, getEntity, listStoreEntities, removeComponent, setComponent, type ListInput } from "../lib/entities/store.ts";
import { searchEntities } from "../lib/entities/search.ts";
import { activeMods } from "../lib/mods/catalog.ts";
import { mayRead } from "@yard/shared/mod";
import { deliverOutbox, useRealtimeBroker } from "../lib/entities/systems.ts";
import { registerSearchIndexers } from "../lib/search-index.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["entities"];
const WsParam = z.object({ ws: z.string() });
const EntityParam = z.object({ ws: z.string(), entity: z.string().min(3).max(300) });
const ComponentParam = EntityParam.extend({ type: z.string().min(1).max(120) });
const ListQuery = z.object({
	kind: z.string().max(120).optional(),
	/** Comma-separated component types the entity must have: `Title,Schedule`. */
	has: z.string().max(1000).optional(),
	/** Comma-separated `Type.field:value` filters on indexed fields: `Status.state:done,Tags.tags:urgent`; `a|b` is either. */
	where: z.string().max(2000).optional(),
	/** The mod whose view or frame reads (`yard.query`): it may read its own kinds and those it lists as `read: <kind>`. */
	caller: z.string().max(64).optional(),
	q: z.string().max(200).optional(),
	/** Only entities put into this place (`doc:…`, `conversation:…`), as their `UsedIn` lists it. */
	place: z.string().min(3).max(300).optional(),
	cursor: z.string().max(40).optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
});
const Ok = z.object({ ok: z.literal(true) });

/** The entity search's query: words, entity kinds, the next page. */
export const EntitySearchQuery = z.object({
	q: z.string().max(200).default(""),
	kinds: z.string().max(400).optional().openapi({ description: "Comma-separated entity kinds (`doc,task,file`)" }),
	cursor: z.string().max(20).optional(),
	limit: z.coerce.number().int().min(1).max(100).optional(),
});
const search = createRoute({
	method: "get",
	path: "/workspaces/{ws}/entities/search",
	tags,
	summary: "Find entities with a Title by their words (projects, files, docs, tasks, messages, monitors, mods' kinds…); only what the caller may open. ⌘K, Everything and Files ask this",
	request: { params: WsParam, query: EntitySearchQuery },
	responses: { 200: jsonRes(SearchResults), ...errorResponses },
});

/** What `userId` finds: the entity search, limited per person. */
export async function runEntitySearch(deps: AppDeps, input: { workspaceId: string; userId: string; query: z.infer<typeof EntitySearchQuery> }) {
	await deps.limiter.hit(`search:${input.userId}`, { max: 600, windowMs: 60_000 });
	const { q, kinds, cursor, limit } = input.query;
	return searchEntities(deps.db, { workspaceId: input.workspaceId, userId: input.userId, q, kinds: kinds?.split(",").filter(Boolean), cursor, limit });
}

const list = createRoute({ method: "get", path: "/workspaces/{ws}/entities", tags, summary: "Entities of a workspace with their components, newest first: the store's and those adapters show (projects, tasks, docs, conversations, monitors, computers)", request: { params: WsParam, query: ListQuery }, responses: { 200: jsonRes(StoredEntityList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/entities", tags, summary: "Make an entity of a registered kind with its components", request: { params: WsParam, body: jsonBody(CreateStoredEntity) }, responses: { 200: jsonRes(StoredEntity), ...errorResponses } });
const show = createRoute({ method: "get", path: "/workspaces/{ws}/entities/{entity}", tags, summary: "One entity with the components the caller may see", request: { params: EntityParam }, responses: { 200: jsonRes(StoredEntity), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/workspaces/{ws}/entities/{entity}", tags, summary: "Delete an entity: search, links and lists drop it", request: { params: EntityParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const setOne = createRoute({ method: "patch", path: "/workspaces/{ws}/entities/{entity}/components/{type}", tags, summary: "Set one component; a stale version is refused with 409", request: { params: ComponentParam, body: jsonBody(SetStoredComponent) }, responses: { 200: jsonRes(StoredComponent), ...errorResponses } });
const removeOne = createRoute({ method: "delete", path: "/workspaces/{ws}/entities/{entity}/components/{type}", tags, summary: "Take a component off an entity", request: { params: ComponentParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const embed = createRoute({ method: "post", path: "/workspaces/{ws}/entities/{entity}/embed", tags, summary: "Put an entity into a place, live or as a dated snapshot; the entity's UsedIn lists the place", request: { params: EntityParam, body: jsonBody(EmbedStoredEntity) }, responses: { 200: jsonRes(EmbeddedEntity), ...errorResponses } });
const types = createRoute({ method: "get", path: "/component-types", tags, summary: "The registered component types with their schemas", responses: { 200: jsonRes(ComponentTypeList), ...errorResponses } });

/**
 * A mod's view or frame reads only what its mod may: its own kinds, and the kinds it lists as `read: <kind>`, which an
 * admin allowed when the mod was turned on. The web checks the same before it asks (`mayRead`).
 */
async function checkCallerReads(db: AppDeps["db"], scope: { org: { id: string }; workspace: { id: string }; auth: { user: { id: string } } }, caller: string, kind: string | undefined): Promise<void> {
	if (!kind) throw new RequestError(400, "kind_required", "A mod reads one kind at a time: name it with kind");
	const on = await activeMods(db, { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id });
	const entry = on.find((m) => m.id === caller);
	if (!entry) throw new RequestError(403, "mod_off", `${caller} is not on here`);
	if (!mayRead(caller, entry.checked.manifest?.needs ?? [], kind)) throw new RequestError(403, "needs_missing", `${caller} does not list read: ${kind} under needs`);
}

function parseWhere(where: string | undefined): ListInput["where"] {
	if (!where) return [];
	return where.split(",").map((part) => {
		const match = part.trim().match(/^((?:[a-z][a-z0-9-]*\.)?[A-Z][A-Za-z0-9]*)\.([A-Za-z0-9_.]+):(.*)$/);
		if (!match) throw new RequestError(400, "invalid_filter", `"${part}" is not Type.field:value`);
		const anyOf = match[3]!.split("|");
		return anyOf.length > 1 ? { type: match[1]!, field: match[2]!, value: anyOf[0]!, anyOf } : { type: match[1]!, field: match[2]!, value: match[3]! };
	});
}


/**
 * The entity store (docs/decisions/README.md, decision 27; docs/public/features/entities.md). Anyone who may open
 * the workspace reads its entities; people who may edit it change them. Kinds shown by an adapter are changed
 * through their own routes.
 */
export function registerEntityRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const ctx = { db, broker: deps.broker };
	useRealtimeBroker(deps.broker);
	registerSearchIndexers();

	// Before `/entities/{entity}`, which would take `search` for an id.
	v1.openapi(search, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await runEntitySearch(deps, { workspaceId: scope.workspace.id, userId: scope.auth.user.id, query: c.req.valid("query") }), 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		const q = c.req.valid("query");
		if (q.caller && q.caller !== "core") await checkCallerReads(db, scope, q.caller, q.kind);
		const input: ListInput = { workspaceId: scope.workspace.id, kind: q.kind, has: q.has?.split(",").map((s) => s.trim()).filter(Boolean), where: parseWhere(q.where), q: q.q, place: q.place, before: q.cursor ? new Date(q.cursor) : undefined, limit: q.limit + 1 };
		if (input.before && Number.isNaN(input.before.getTime())) throw new RequestError(400, "invalid_cursor");
		const viewer = { userId: scope.auth.user.id };
		// A kind an adapter shows lists its table's rows, and any the store holds of that kind too (made before it had one).
		const fits = (a: EntityAdapter) => (input.has ?? []).every((type) => a.provides.includes(type)) && (input.where ?? []).every((w) => a.provides.includes(w.type)) && (!input.place || a.provides.includes("UsedIn"));
		const sources = q.kind ? [...(entityAdapter(q.kind) && fits(entityAdapter(q.kind)!) ? [entityAdapter(q.kind)] : []), undefined] : [undefined, ...entityAdapters().filter(fits)];
		const pages = await Promise.all(sources.map((adapter) => (adapter ? adapter.list(db, input, viewer) : listStoreEntities(db, input, viewer))));
		const merged = pages.flat().sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
		const entities = merged.slice(0, q.limit);
		return c.json({ entities, cursor: merged.length > q.limit ? (entities.at(-1)?.createdAt ?? null) : null }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		if (entityAdapter(body.kind)) throw new RequestError(400, "kind_has_own_routes", `A ${body.kind} is made through its own page, not the entity store`);
		const row = await createEntity(db, { orgId: scope.org.id, workspaceId: scope.workspace.id, kind: body.kind, components: body.components, by: scope.auth.user.id, createdBy: scope.auth.user.id });
		await deliverOutbox(ctx, { entityIds: [row.id] });
		return c.json(await getEntity(db, scope.workspace.id, row.id, { userId: scope.auth.user.id }), 200);
	});

	v1.openapi(show, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireWorkspace(c, params.ws, "view");
		const viewer = { userId: scope.auth.user.id };
		const other = adaptedId(params.entity);
		if (other) {
			const found = await other.adapter.get(db, scope.workspace.id, other.rawId, viewer);
			if (found) return c.json(found, 200);
		}
		return c.json(await getEntity(db, scope.workspace.id, params.entity, viewer), 200);
	});

	/** Edit rights, and the entity in the store: one an adapter shows is changed where it lives. */
	const writable = async (wsId: string, id: string, c: Context<AppEnv>) => {
		const scope = await requireWorkspace(c, wsId, "edit");
		const row = await entityRow(db, id);
		if (!row || row.workspaceId !== scope.workspace.id) {
			const other = adaptedId(id);
			if (other && (await other.adapter.get(db, scope.workspace.id, other.rawId, null))) throw new RequestError(400, "kind_has_own_routes", "This is changed through its own page, not the entity store");
			throw notFound("entity_not_found");
		}
		return scope;
	};

	v1.openapi(setOne, async (c) => {
		const params = c.req.valid("param");
		const scope = await writable(params.ws, params.entity, c);
		const body = c.req.valid("json");
		// `visibleTo` only narrows: someone it names who may not open the workspace still gets a 404 here.
		const saved = await setComponent(db, scope.workspace.id, params.entity, { type: params.type, data: body.data, version: body.version, visibleTo: body.visibleTo, by: scope.auth.user.id });
		await deliverOutbox(ctx, { entityIds: [params.entity] });
		return c.json(saved, 200);
	});

	v1.openapi(removeOne, async (c) => {
		const params = c.req.valid("param");
		const scope = await writable(params.ws, params.entity, c);
		await removeComponent(db, scope.workspace.id, params.entity, params.type, scope.auth.user.id);
		await deliverOutbox(ctx, { entityIds: [params.entity] });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(embed, async (c) => {
		const params = c.req.valid("param");
		const scope = await writable(params.ws, params.entity, c);
		const body = c.req.valid("json");
		const made = await embedEntity(db, { orgId: scope.org.id, workspaceId: scope.workspace.id, id: params.entity, place: body.place, as: body.as, by: scope.auth.user.id, viewer: { userId: scope.auth.user.id } });
		await deliverOutbox(ctx, { entityIds: [params.entity, made.entity.id] });
		return c.json(made, 200);
	});

	v1.openapi(remove, async (c) => {
		const params = c.req.valid("param");
		const scope = await writable(params.ws, params.entity, c);
		await deleteEntity(db, scope.workspace.id, params.entity, scope.auth.user.id);
		await deliverOutbox(ctx, { entityIds: [params.entity] });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(types, async (c) => {
		requireAuth(c);
		return c.json(
			{
				types: registeredComponentTypes().map((def) => ({ type: def.type, ownerMod: def.ownerMod, storage: def.storage, indexed: [...def.indexed], about: def.about, personal: def.personal ?? false, schema: zod.toJSONSchema(def.schema, { unrepresentable: "any" }) })),
			},
			200,
		);
	});
}
