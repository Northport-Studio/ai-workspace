/**
 * The API's systems and the worker that delivers the event outbox to them. A system runs for every event it listens
 * to on an entity that has the components it reads (`systemWants`); events of one entity are delivered in order.
 * A failing system is retried with the next pass and given up on after `MAX_ATTEMPTS` (the event is marked dead:
 * a mod's dead events show under its Report broken).
 *
 * Core systems here: search (`Title`, `Text`), links (`Text`) and the realtime relay. Runner systems (mod code, sync)
 * read the same outbox through the runner link (plan 4); web systems get `entity.changed` frames.
 */
import { entityKey, referencesOfMarkdown, type EntityEvent, type SystemDef, systemWants } from "@yard/shared/entity";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { entity, entityComponent, eventOutbox } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { dropLinksOf, linksGone, syncLinks } from "../links.ts";
import { indexEntry, unindex } from "../search.ts";

export type ApiSystemContext = Pick<AppDeps, "db" | "broker">;
export type ApiSystem = SystemDef<ApiSystemContext>;

const MAX_ATTEMPTS = 5;
const systems = new Map<string, ApiSystem>();

export function registerApiSystem(system: ApiSystem): () => void {
	if (system.where !== "api") throw new Error(`${system.id} runs on ${system.where}, not in the API`);
	systems.set(system.id, system);
	return () => systems.delete(system.id);
}

export const apiSystems = (): ApiSystem[] => [...systems.values()];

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

/** Pending and dead events, for health and Report broken. */
export async function outboxBacklog(db: Db): Promise<{ pending: number; dead: number }> {
	const [row] = await db
		.select({ pending: sql<number>`count(*) filter (where ${eventOutbox.deliveredAt} is null and ${eventOutbox.deadAt} is null)::int`, dead: sql<number>`count(*) filter (where ${eventOutbox.deadAt} is not null)::int` })
		.from(eventOutbox);
	return row ?? { pending: 0, dead: 0 };
}

async function current(db: Db, id: string) {
	const [row] = await db.select().from(entity).where(eq(entity.id, id));
	if (!row || row.deletedAt) return null;
	const components = await db.select().from(entityComponent).where(eq(entityComponent.entityId, id));
	return { row, components: new Map(components.map((c) => [c.type, c])) };
}

/** Search: an entity with a `Title` is found by ⌘K and Everything; its `Text` is the body. */
registerApiSystem({
	id: "core.search",
	reads: ["Title"],
	on: ["entity.created", "component.set", "component.removed", "entity.deleted"],
	where: "api",
	async run({ db }, events) {
		for (const event of events) {
			if (!event.workspaceId) continue;
			const found = await current(db, event.entityId);
			const title = found?.components.get("Title");
			if (!found || !title) {
				await unindex(db, event.workspaceId, event.entityId);
				continue;
			}
			const text = found.components.get("Text");
			// What is narrowed is found only by those it is narrowed to: the title's and the body's lists, together.
			const visibleTo = title.visibleTo ?? text?.visibleTo ?? null;
			await indexEntry(db, {
				workspaceId: event.workspaceId,
				key: event.entityId,
				kind: found.row.kind,
				title: (title.data as { text: string }).text,
				body: text && (!text.visibleTo || text.visibleTo === visibleTo) ? (text.data as { markdown: string }).markdown : null,
				visibleTo,
				updatedAt: title.updatedAt > (text?.updatedAt ?? title.updatedAt) ? title.updatedAt : (text?.updatedAt ?? title.updatedAt),
			});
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
			const found = await current(db, event.entityId);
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
	run({ broker }, events) {
		for (const event of events) {
			if (!event.workspaceId) continue;
			broker.publish(`ws:${event.workspaceId}`, "entity.changed", { workspaceId: event.workspaceId, entityId: event.entityId, kind: event.entityKind, event: event.kind, component: event.component });
		}
	},
});
