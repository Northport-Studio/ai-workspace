/**
 * The entity store: entities and their components, with every change written to the event outbox in the same
 * transaction. Systems (`systems.ts`) react to the outbox; nothing here calls search, links or the relay itself.
 *
 * Who may see what: an entity is open to whoever may open its workspace (the routes check that); a component with
 * `visible_to` narrows it to those people. Kinds with a table of their own show here through `adapters.ts`.
 */
import { newId, notFound, RequestError } from "@yard/shared";
import { type StoredComponent, type StoredEntity } from "@yard/shared/contract";
import { componentType, entityContextMarkdown, entityKindOf, parseComponent, registerModKind, STORE_KIND_PATTERN, type EntityEventKind, type ModKindInput } from "@yard/shared/entity";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { entity, entityComponent, eventOutbox } from "../../db/schema/index.ts";
import { likeContains } from "../search.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type EntityRow = typeof entity.$inferSelect;
type ComponentRow = typeof entityComponent.$inferSelect;

/** Who is reading: a person's id, for `visible_to`. */
export interface Viewer {
	userId: string;
}

/** Who is writing: a user id, `agent:<name>` or `mod:<id>`. */
export type Writer = string;

/** Kinds the store accepts beyond the registry: a mod's kinds, registered when the mod is turned on. */
const storeKinds = new Map<string, { ownerMod: string }>();

/**
 * A mod's kind (`jira.issue`). Core kinds come from the entity registry (`kinds.ts`). With a `label`, the kind is
 * registered there too (`registerModKind`): search, Everything and drag as context know it with no other code.
 */
export function registerStoreKind(kind: string, ownerMod: string, describe?: Omit<ModKindInput, "kind">): () => void {
	if (!STORE_KIND_PATTERN.test(kind)) throw new Error(`"${kind}" is not a kind`);
	storeKinds.set(kind, { ownerMod });
	const unregister = describe ? registerModKind({ kind, ...describe }) : () => {};
	return () => {
		storeKinds.delete(kind);
		unregister();
	};
}

/** The mod that owns a kind: `core` for the registry's, the mod's for its own; undefined when nobody registered it. */
export function ownerOfKind(kind: string): string | undefined {
	const own = storeKinds.get(kind);
	if (own) return own.ownerMod;
	return entityKindOf(kind) ? "core" : undefined;
}

function checked(type: string, data: unknown): unknown {
	const parsed = parseComponent(type, data);
	if (!parsed.ok) throw new RequestError(400, componentType(type) ? "invalid_component" : "unknown_component", parsed.reason);
	return parsed.data;
}

async function emit(tx: Tx, row: Pick<EntityRow, "id" | "orgId" | "workspaceId" | "kind">, kind: EntityEventKind, component: string | null, payload: unknown): Promise<void> {
	await tx.insert(eventOutbox).values({ orgId: row.orgId, workspaceId: row.workspaceId, entityId: row.id, entityKind: row.kind, kind, component, payload: payload ?? null });
}

const componentDto = (row: ComponentRow): StoredComponent => ({ data: row.data, version: row.version, visibleTo: row.visibleTo ?? null, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() });

const sees = (row: Pick<ComponentRow, "visibleTo">, viewer: Viewer | null): boolean => !row.visibleTo || (viewer !== null && row.visibleTo.includes(viewer.userId));

export function toDto(row: EntityRow, components: ComponentRow[], viewer: Viewer | null): StoredEntity {
	return {
		id: row.id,
		kind: row.kind,
		workspaceId: row.workspaceId,
		ownerMod: row.ownerMod,
		source: "store",
		createdBy: row.createdBy,
		createdAt: row.createdAt.toISOString(),
		components: Object.fromEntries(components.filter((c) => sees(c, viewer)).map((c) => [c.type, componentDto(c)])),
	};
}

export interface CreateInput {
	orgId: string;
	workspaceId: string | null;
	kind: string;
	components: Record<string, unknown>;
	by: Writer;
	/** A user id for `created_by`; null for an agent or a mod. */
	createdBy?: string | null;
}

/** Makes an entity with its components. A kind nobody registered, or a component that fails its schema, is a 400. */
export async function createEntity(db: Db, input: CreateInput): Promise<EntityRow> {
	const ownerMod = ownerOfKind(input.kind);
	if (!ownerMod) throw new RequestError(400, "unknown_kind", `No kind "${input.kind}" is registered`);
	const values = Object.entries(input.components).map(([type, data]) => ({ type, data: checked(type, data) }));
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(entity)
			.values({ id: `${input.kind}:${newId("ent")}`, kind: input.kind, orgId: input.orgId, workspaceId: input.workspaceId, ownerMod, createdBy: input.createdBy ?? null })
			.returning();
		await emit(tx, row!, "entity.created", null, { kind: input.kind });
		for (const value of values) {
			await tx.insert(entityComponent).values({ entityId: row!.id, type: value.type, data: value.data, updatedBy: input.by });
			await emit(tx, row!, "component.set", value.type, { data: value.data, version: 1 });
		}
		return row!;
	});
}

/** The entity's row, if it is there and not deleted. */
export async function entityRow(db: Db | Tx, id: string): Promise<EntityRow | null> {
	const [row] = await db
		.select()
		.from(entity)
		.where(and(eq(entity.id, id), isNull(entity.deletedAt)));
	return row ?? null;
}

export async function componentsOf(db: Db | Tx, ids: string[]): Promise<Map<string, ComponentRow[]>> {
	const out = new Map<string, ComponentRow[]>();
	if (!ids.length) return out;
	const rows = await db.select().from(entityComponent).where(inArray(entityComponent.entityId, ids)).orderBy(asc(entityComponent.type));
	for (const row of rows) {
		const list = out.get(row.entityId) ?? [];
		list.push(row);
		out.set(row.entityId, list);
	}
	return out;
}

/** An entity of a workspace with the components the viewer may see. Another workspace's is "not found". */
export async function getEntity(db: Db, workspaceId: string, id: string, viewer: Viewer | null): Promise<StoredEntity> {
	const row = await entityRow(db, id);
	if (!row || row.workspaceId !== workspaceId) throw notFound("entity_not_found");
	return toDto(row, (await componentsOf(db, [row.id])).get(row.id) ?? [], viewer);
}

/**
 * An entity's context file, as the person asking may see it: null when it is not in this workspace, is deleted, or
 * its `Context` says it is not context. `chat` is the chat that reads it: personal fields allowed there go in.
 */
export async function entityContextFile(db: Db, workspaceId: string, id: string, viewer: Viewer, chat?: string | null): Promise<{ path: string; text: string } | null> {
	const row = await entityRow(db, id);
	if (!row || row.workspaceId !== workspaceId) return null;
	const dto = toDto(row, (await componentsOf(db, [row.id])).get(row.id) ?? [], viewer);
	if ((dto.components.Context?.data as { contextual?: boolean } | undefined)?.contextual === false) return null;
	return { path: `entities/${row.kind}/${row.id.slice(row.kind.length + 1)}.md`, text: entityContextMarkdown(dto, { chat }) };
}

export interface ListInput {
	workspaceId: string;
	kind?: string;
	/** Only entities that have every one of these components. */
	has?: string[];
	/** `Type.field` equals a value, on an indexed field. */
	where?: { type: string; field: string; value: string; anyOf?: string[] }[];
	/** Words in the `Title`. */
	q?: string;
	/** Only entities put into this place (`doc:…`, `conversation:…`): their `UsedIn` lists it. */
	place?: string;
	/** Older than this `createdAt` (the previous page's cursor). */
	before?: Date;
	limit: number;
}

/** Store entities of a workspace, newest first. */
export async function listStoreEntities(db: Db, input: ListInput, viewer: Viewer | null): Promise<StoredEntity[]> {
	const conditions = [eq(entity.workspaceId, input.workspaceId), isNull(entity.deletedAt)];
	if (input.kind) conditions.push(eq(entity.kind, input.kind));
	if (input.before) conditions.push(lt(entity.createdAt, input.before));
	// A component counts only when the viewer may see it: a filter must not reveal what is hidden from them.
	const visible = viewer ? sql`(c.visible_to is null or ${viewer.userId} = any(c.visible_to))` : sql`c.visible_to is null`;
	for (const type of input.has ?? []) conditions.push(sql`exists (select 1 from ${entityComponent} c where c.entity_id = ${entity.id} and c.type = ${type} and ${visible})`);
	for (const filter of input.where ?? []) {
		const def = componentType(filter.type);
		if (!def?.indexed.includes(filter.field)) throw new RequestError(400, "not_indexed", `${filter.type}.${filter.field} is not a field lists can filter on`);
		const path = `{${filter.field.split(".").join(",")}}`;
		// An array field matches when it holds the value (`Tags.tags:urgent`), a plain one when it equals it.
		const values = filter.anyOf?.length ? filter.anyOf : [filter.value];
		const matches = sql.join(
			values.map((value) => sql`(c.data #>> ${path} = ${value} or (jsonb_typeof(c.data #> ${path}) = 'array' and c.data #> ${path} ? ${value}))`),
			sql` or `,
		);
		conditions.push(sql`exists (select 1 from ${entityComponent} c where c.entity_id = ${entity.id} and c.type = ${filter.type} and ${visible} and (${matches}))`);
	}
	if (input.place) conditions.push(sql`exists (select 1 from ${entityComponent} c where c.entity_id = ${entity.id} and c.type = 'UsedIn' and ${visible} and c.data->'places' @> ${JSON.stringify([{ key: input.place }])}::jsonb)`);
	if (input.q?.trim()) {
		const like = likeContains(input.q);
		conditions.push(sql`exists (select 1 from ${entityComponent} c where c.entity_id = ${entity.id} and c.type = 'Title' and ${visible} and c.data->>'text' ilike ${like})`);
	}
	const rows = await db
		.select()
		.from(entity)
		.where(and(...conditions))
		.orderBy(desc(entity.createdAt), desc(entity.id))
		.limit(input.limit);
	const components = await componentsOf(
		db,
		rows.map((r) => r.id),
	);
	return rows.map((row) => toDto(row, components.get(row.id) ?? [], viewer));
}

export interface SetInput {
	type: string;
	data: unknown;
	/** The version the writer read; 0 when it expects none. Undefined: last write wins. */
	version?: number;
	visibleTo?: string[] | null;
	by: Writer;
}

/** Sets one component. A stale `version` is a 409, so two people editing never overwrite each other silently. */
export async function setComponent(db: Db, workspaceId: string, id: string, input: SetInput): Promise<StoredComponent> {
	const data = checked(input.type, input.data);
	return db.transaction(async (tx) => {
		const row = await entityRow(tx, id);
		if (!row || row.workspaceId !== workspaceId) throw notFound("entity_not_found");
		const [current] = await tx
			.select()
			.from(entityComponent)
			.where(and(eq(entityComponent.entityId, id), eq(entityComponent.type, input.type)))
			.for("update");
		const have = current?.version ?? 0;
		if (input.version !== undefined && input.version !== have) throw new RequestError(409, "component_changed", `${input.type} changed since it was read (version ${have}, not ${input.version})`);
		const visibleTo = input.visibleTo === undefined ? (current?.visibleTo ?? null) : input.visibleTo;
		const [saved] = current
			? await tx
					.update(entityComponent)
					.set({ data, version: have + 1, visibleTo, updatedBy: input.by })
					.where(and(eq(entityComponent.entityId, id), eq(entityComponent.type, input.type)))
					.returning()
			: await tx.insert(entityComponent).values({ entityId: id, type: input.type, data, visibleTo, updatedBy: input.by }).returning();
		await emit(tx, row, "component.set", input.type, { data, version: saved!.version, previous: current?.data ?? null });
		return componentDto(saved!);
	});
}

type UsedInPlace = { key: string; label?: string; as: "live" | "snapshot"; snapshot?: string; at: string };

/**
 * Puts an entity into a place (a chart dropped in a doc, a pane or a chat). Live: the place shows the entity itself.
 * Snapshot: a copy dated now (`Chart.snapshotAt`), without its `Query`, so it stays as it was when the data changes.
 * Either way the entity's `UsedIn` lists the place; a place is listed once, its latest way.
 */
export async function embedEntity(db: Db, input: { orgId: string; workspaceId: string; id: string; place: { key: string; label?: string }; as: "live" | "snapshot"; by: string; viewer: Viewer }): Promise<{ entity: StoredEntity; usedIn: UsedInPlace[] }> {
	const source = await getEntity(db, input.workspaceId, input.id, input.viewer);
	const at = new Date().toISOString();
	let shown = source;
	if (input.as === "snapshot") {
		const copied: Record<string, unknown> = {};
		for (const [type, component] of Object.entries(source.components)) {
			if (type === "Query" || type === "UsedIn" || type === "Link" || type === "Schedule") continue;
			copied[type] = type === "Chart" ? { ...(component.data as object), snapshotAt: at } : component.data;
		}
		const row = await createEntity(db, { orgId: input.orgId, workspaceId: input.workspaceId, kind: source.kind, components: copied, by: input.by, createdBy: input.by });
		shown = await getEntity(db, input.workspaceId, row.id, input.viewer);
	}
	const current = source.components.UsedIn;
	const places = ((current?.data as { places?: UsedInPlace[] } | undefined)?.places ?? []).filter((place) => place.key !== input.place.key);
	const entry: UsedInPlace = { key: input.place.key, ...(input.place.label ? { label: input.place.label } : {}), as: input.as, ...(input.as === "snapshot" ? { snapshot: shown.id } : {}), at };
	const usedIn = [...places, entry].slice(-500);
	await setComponent(db, input.workspaceId, input.id, { type: "UsedIn", data: { places: usedIn }, by: input.by });
	return { entity: shown, usedIn };
}

export async function removeComponent(db: Db, workspaceId: string, id: string, type: string, by: Writer): Promise<void> {
	await db.transaction(async (tx) => {
		const row = await entityRow(tx, id);
		if (!row || row.workspaceId !== workspaceId) throw notFound("entity_not_found");
		const gone = await tx
			.delete(entityComponent)
			.where(and(eq(entityComponent.entityId, id), eq(entityComponent.type, type)))
			.returning({ type: entityComponent.type });
		if (!gone.length) throw notFound("component_not_found");
		await emit(tx, row, "component.removed", type, { by });
	});
}

/** Soft-deletes an entity: systems see `entity.deleted` and drop it from search, links and lists. */
export async function deleteEntity(db: Db, workspaceId: string, id: string, by: Writer): Promise<void> {
	await db.transaction(async (tx) => {
		const row = await entityRow(tx, id);
		if (!row || row.workspaceId !== workspaceId) throw notFound("entity_not_found");
		await tx.update(entity).set({ deletedAt: new Date() }).where(eq(entity.id, id));
		const had = await tx.select({ type: entityComponent.type }).from(entityComponent).where(eq(entityComponent.entityId, id));
		await emit(
			tx,
			row,
			"entity.deleted",
			null,
			{ by, had: had.map((c) => c.type) },
		);
	});
}
