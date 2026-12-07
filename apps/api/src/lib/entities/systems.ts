/**
 * The API's systems and the worker that delivers the event outbox to them. A system runs for every event it listens
 * to on an entity that has the components it reads (`systemWants`); events of one entity are delivered in order.
 * A failing system is retried with the next pass and given up on after `MAX_ATTEMPTS` (the event is marked dead:
 * a mod's dead events show under its Report broken).
 *
 * Core systems here: search (`Title`, `Text`), links (`Text`) and the realtime relay. Runner systems (mod code, sync)
 * read the same outbox through the runner link (plan 4); web systems get `entity.changed` frames.
 */
import type { StoredEntity } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown, type EntityEvent, type SystemDef, systemWants } from "@yard/shared/entity";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { entity, entityComponent, eventOutbox, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { dropLinksOf, linksGone, syncLinks } from "../links.ts";
import { indexEntry, unindex } from "../search.ts";
import { adaptedId, entityAdapter } from "./adapters.ts";

/** What systems run with. A change written where no broker is at hand (a task saved by the tasks box) is relayed by the app's. */
export type ApiSystemContext = Pick<AppDeps, "db"> & Partial<Pick<AppDeps, "broker">>;
export type ApiSystem = SystemDef<ApiSystemContext>;

const MAX_ATTEMPTS = 5;
const systems = new Map<string, ApiSystem>();
let appBroker: AppDeps["broker"] | null = null;

/** The broker `core.realtime` relays through when a change came with none (set when the routes are made). */
export function useRealtimeBroker(broker: AppDeps["broker"]): void {
	appBroker = broker;
}

export function registerApiSystem(system: ApiSystem): () => void {
	if (system.where !== "api") throw new Error(`${system.id} runs on ${system.where}, not in the API`);
	systems.set(system.id, system);
	return () => systems.delete(system.id);
}

type OutboxRow = typeof eventOutbox.$inferSelect;
const toEvent = (row: OutboxRow): EntityEvent => ({ id: row.id, workspaceId: row.workspaceId, entityId: row.entityId, entityKind: row.entityKind, kind: row.kind as EntityEvent["kind"], component: row.component, payload: row.payload });

async function typesOf(db: Db, ids: string[]): Promise<Map<string, Set<string>>> {
	const out = new Map<string, Set<string>>();
	if (!ids.length) return out;
	const rows = await db.select({ entityId: entityComponent.entityId, type: entityComponent.type }).from(entityComponent).where(inArray(entityComponent.entityId, ids));
	for (const row of rows) out.set(row.entityId, (out.get(row.entityId) ?? new Set()).add(row.type));
	return out;
}

/**
 * Delivers pending events, oldest first, to every system that wants them. `entityIds` limits a pass to some
 * entities (a route delivers its own change before it answers, so the next read already sees it in search).
 */
export async function deliverOutbox(ctx: ApiSystemContext, opts: { entityIds?: string[]; limit?: number } = {}): Promise<{ delivered: number; failed: number }> {
	// A mod webhook's calls share the table but not the systems: `mods/webhooks.ts` runs them.
	const conditions = [isNull(eventOutbox.deliveredAt), isNull(eventOutbox.deadAt), ne(eventOutbox.kind, "webhook.received")];
	if (opts.entityIds?.length) conditions.push(inArray(eventOutbox.entityId, opts.entityIds));
	const rows = await ctx.db
		.select()
		.from(eventOutbox)
		.where(and(...conditions))
		.orderBy(asc(eventOutbox.id))
		.limit(opts.limit ?? 500);
	if (!rows.length) return { delivered: 0, failed: 0 };
	const has = await typesOf(ctx.db, [...new Set(rows.map((r) => r.entityId))]);
	// An entity an adapter shows has no component rows: it has what its adapter provides.
	// One that lives in its own table with no adapter (a message, a comment, an upload) has what its event carries.
	for (const row of rows) {
		const other = has.has(row.entityId) ? null : adaptedId(row.entityId);
		if (other) has.set(row.entityId, new Set(other.adapter.provides));
		else if (!has.has(row.entityId)) {
			const carried = searchRowOf(row.payload);
			if (carried) has.set(row.entityId, new Set(carried.body ? ["Title", "Text"] : ["Title"]));
		}
	}
	const blocked = new Set<string>();
	let delivered = 0;
	let failed = 0;
	for (const row of rows) {
		// An entity whose earlier event failed waits: its systems must see its events in order.
		if (blocked.has(row.entityId)) continue;
		const event = toEvent(row);
		const types = row.kind === "entity.deleted" ? new Set(((row.payload as { had?: string[] } | null)?.had ?? []) as string[]) : (has.get(row.entityId) ?? new Set<string>());
		const errors: string[] = [];
		for (const system of systems.values()) {
			if (!systemWants(system, event, types)) continue;
			try {
				await system.run(ctx, [event]);
			} catch (err) {
				errors.push(`${system.id}: ${err instanceof Error ? err.message : String(err)}`);
			}
		}
		if (!errors.length) {
			await ctx.db.update(eventOutbox).set({ deliveredAt: new Date() }).where(eq(eventOutbox.id, row.id));
			delivered++;
			continue;
		}
		failed++;
		blocked.add(row.entityId);
		const attempts = row.attempts + 1;
		await ctx.db
			.update(eventOutbox)
			.set({ attempts, lastError: errors.join("\n").slice(0, 4000), ...(attempts >= MAX_ATTEMPTS ? { deadAt: new Date() } : {}) })
			.where(eq(eventOutbox.id, row.id));
		console.error(JSON.stringify({ tag: "entity_system_failed", eventId: row.id, entityId: row.entityId, attempts, errors }));
	}
	return { delivered, failed };
}

/** Delivers what routes left (a crash between commit and delivery, a retry) every few seconds, on one API node. */
export function startOutboxWorker(ctx: ApiSystemContext, leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
	const pass = async () => {
		for (let round = 0; round < 20; round++) if (!(await deliverOutbox(ctx)).delivered) break;
	};
	const timer = setInterval(() => void leader("entity-outbox", pass).catch(() => {}), 5_000);
	timer.unref?.();
}

type Current = { kind: string; components: Map<string, { data: unknown; visibleTo: string[] | null; updatedAt: Date }> };

const currentOf = (e: StoredEntity): Current => ({ kind: e.kind, components: new Map(Object.entries(e.components).map(([type, c]) => [type, { data: c.data, visibleTo: c.visibleTo ?? null, updatedAt: new Date(c.updatedAt) }])) });

/** An entity as it is now: the store's rows, or what its adapter reads from the table it lives in. */
async function current(db: Db, id: string, workspaceId: string): Promise<Current | null> {
	const [row] = await db.select().from(entity).where(eq(entity.id, id));
	if (row) {
		if (row.deletedAt) return null;
		const components = await db.select().from(entityComponent).where(eq(entityComponent.entityId, id));
		return { kind: row.kind, components: new Map(components.map((c) => [c.type, c])) };
	}
	const other = adaptedId(id);
	const found = other ? await other.adapter.get(db, workspaceId, other.rawId, null) : null;
	return found ? currentOf(found) : null;
}

/**
 * What search keeps of an entity that its components do not say: one living in its own table with no adapter (a
 * message, a comment, an upload), or one found by more than its `Title` (a task by its number, `T-12`). Its change
 * event carries it (`entityChanged`).
 */
export interface SearchRow {
	title: string;
	body?: string | null;
	by?: string | null;
	/** Null: everyone in the workspace. */
	visibleTo?: string[] | null;
	updatedAt?: Date | string;
}

function searchRowOf(payload: unknown): SearchRow | null {
	const row = (payload as { search?: SearchRow } | null)?.search;
	return row && typeof row.title === "string" ? row : null;
}

/** Writes an entity's search row from what its event carried, else from its `Title` and `Text`; one with neither is not found. */
export async function indexEntity(db: Db, workspaceId: string, id: string, found: Current | null, carried?: SearchRow | null): Promise<void> {
	if (carried) {
		const kind = found?.kind ?? id.slice(0, id.indexOf(":"));
		await indexEntry(db, { workspaceId, key: id, kind, title: carried.title, body: carried.body ?? null, by: carried.by ?? null, visibleTo: carried.visibleTo ?? null, updatedAt: carried.updatedAt ? new Date(carried.updatedAt) : undefined });
		return;
	}
	const title = found?.components.get("Title");
	if (!found || !title) return unindex(db, workspaceId, id);
	const text = found.components.get("Text");
	// What is narrowed is found only by those it is narrowed to: the title's and the body's lists, together.
	const visibleTo = title.visibleTo ?? text?.visibleTo ?? null;
	await indexEntry(db, {
		workspaceId,
		key: id,
		kind: found.kind,
		title: (title.data as { text: string }).text,
		body: text && (!text.visibleTo || text.visibleTo === visibleTo) ? (text.data as { markdown: string }).markdown : null,
		visibleTo,
		updatedAt: title.updatedAt > (text?.updatedAt ?? title.updatedAt) ? title.updatedAt : (text?.updatedAt ?? title.updatedAt),
	});
}

/** Indexes what an adapter shows of a workspace (its conversations, its monitors) from before search knew it. */
export async function indexAdapted(db: Db, workspaceId: string, kind: string): Promise<number> {
	const adapter = entityAdapter(kind);
	if (!adapter) return 0;
	const entities = await adapter.list(db, { workspaceId, limit: 5000 }, null);
	for (const e of entities) await indexEntity(db, workspaceId, e.id, currentOf(e));
	return entities.length;
}

/**
 * An entity changed where it lives (a project renamed, a task saved, a monitor gone late, a message sent, an upload
 * landed): the change goes through the outbox like a store entity's, so search, links, realtime and the systems that
 * read it hear it. `search` is what search keeps of one its components do not describe (`SearchRow`).
 */
export async function entityChanged(
	ctx: ApiSystemContext,
	input: { workspaceId: string; id: string; event: "entity.created" | "component.set" | "entity.deleted"; component?: string; search?: SearchRow },
): Promise<void> {
	const other = adaptedId(input.id);
	const kind = other?.adapter.kind ?? input.id.slice(0, Math.max(0, input.id.indexOf(":")));
	if (!kind) return;
	const [ws] = await ctx.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, input.workspaceId));
	if (!ws) return;
	const search = input.search ? { ...input.search, updatedAt: input.search.updatedAt ? new Date(input.search.updatedAt).toISOString() : undefined } : undefined;
	await ctx.db.insert(eventOutbox).values({
		orgId: ws.orgId,
		workspaceId: input.workspaceId,
		entityId: input.id,
		entityKind: kind,
		kind: input.event,
		component: input.event === "component.set" ? (input.component ?? "Title") : null,
		// Gone: search forgets it and its links go, whatever its adapter shows.
		payload: input.event === "entity.deleted" ? { adapter: true, had: [...new Set([...(other?.adapter.provides ?? []), "Title", "Text"])] } : { adapter: true, ...(search ? { search } : {}) },
	});
	await deliverOutbox(ctx, { entityIds: [input.id] });
}

/** An entity that lives in its own table is gone: search forgets it and its links go, through the outbox. */
export const entityRemoved = (ctx: ApiSystemContext, workspaceId: string, id: string): Promise<void> => entityChanged(ctx, { workspaceId, id, event: "entity.deleted" });

/** Search: an entity with a `Title` is found by ⌘K and Everything; its `Text` is the body. */
registerApiSystem({
	id: "core.search",
	reads: ["Title"],
	on: ["entity.created", "component.set", "component.removed", "entity.deleted"],
	where: "api",
	async run({ db }, events) {
		for (const event of events) {
			if (!event.workspaceId) continue;
			if (event.kind === "entity.deleted") {
				await unindex(db, event.workspaceId, event.entityId);
				continue;
			}
			await indexEntity(db, event.workspaceId, event.entityId, await current(db, event.entityId, event.workspaceId), searchRowOf(event.payload));
		}
	},
});

/** Links: what an entity's `Text` references (`[[task:tsk_1]](T-1)`) links from it, both ways, like a doc's. */
registerApiSystem({
	id: "core.links",
	reads: ["Text"],
	on: ["component.set", "component.removed", "entity.deleted"],
	where: "api",
	async run({ db }, events) {
		for (const event of events) {
			if (!event.workspaceId) continue;
			if (event.kind === "entity.deleted") {
				await dropLinksOf(db, event.workspaceId, event.entityId);
				await linksGone(db, event.workspaceId, event.entityId);
				continue;
			}
			if (event.component !== "Text") continue;
			const found = await current(db, event.entityId, event.workspaceId);
			const markdown = (found?.components.get("Text")?.data as { markdown?: string } | undefined)?.markdown ?? "";
			const targets = referencesOfMarkdown(markdown).map((ref) => ({ key: entityKey(ref), relation: "mentions" as const }));
			await syncLinks(db, { workspaceId: event.workspaceId, originKey: event.entityId, fromKey: event.entityId, targets, userId: null });
		}
	},
});

/** Realtime: open tabs of the workspace hear that an entity changed and read it again. */
registerApiSystem({
	id: "core.realtime",
	reads: [],
	on: ["entity.created", "component.set", "component.removed", "entity.deleted"],
	where: "api",
	run(ctx, events) {
		const broker = ctx.broker ?? appBroker;
		for (const event of events) {
			if (!event.workspaceId || !broker) continue;
			const frame = { workspaceId: event.workspaceId, entityId: event.entityId, kind: event.entityKind, event: event.kind, component: event.component };
			// What only some may find (a private entry, a direct message) is told to them alone.
			const narrowed = searchRowOf(event.payload)?.visibleTo;
			if (narrowed) {
				for (const userId of narrowed) broker.publish(`user:${userId}`, "entity.changed", frame);
				continue;
			}
			broker.publish(`ws:${event.workspaceId}`, "entity.changed", frame);
		}
	},
});
