/**
 * Systems: code that runs on every entity with the components it reads, when the events it listens to happen.
 * Search reads `Title` and `Text`, links read `Text`, the realtime relay reads everything. A system says where it
 * runs: `api` (rows only: the API runs no files or processes), `runner` (inside a box on a computer: mod code, sync,
 * schedules) or `web` (the browser's `*.svelte.ts` modules).
 */

export const ENTITY_EVENT_KINDS = ["entity.created", "entity.deleted", "component.set", "component.removed", "action.run"] as const;
export type EntityEventKind = (typeof ENTITY_EVENT_KINDS)[number];

export type SystemWhere = "api" | "runner" | "web";

/** One event of the bus, as the outbox holds it. */
export interface EntityEvent {
	id: number;
	workspaceId: string | null;
	entityId: string;
	entityKind: string;
	kind: EntityEventKind;
	component: string | null;
	payload: unknown;
}

export interface SystemDef<Ctx> {
	/** `core.search`, or `<mod>.<name>` for a mod's. */
	id: string;
	/** Runs only for entities that have every one of these components (or had, for a removal). Empty: every entity. */
	reads: readonly string[];
	on: readonly EntityEventKind[];
	where: SystemWhere;
	run(ctx: Ctx, events: EntityEvent[]): Promise<void> | void;
}

export const defineSystem = <Ctx>(def: SystemDef<Ctx>): SystemDef<Ctx> => def;

/**
 * Whether a system wants an event: it listens to the event's kind, and the entity has the components it reads. A
 * component event for a type the system reads counts even when that component was just removed, so search can
 * drop a thing whose `Title` went away.
 */
export function systemWants(system: Pick<SystemDef<unknown>, "reads" | "on">, event: Pick<EntityEvent, "kind" | "component">, has: ReadonlySet<string>): boolean {
	if (!system.on.includes(event.kind)) return false;
	if (!system.reads.length) return true;
	if (event.kind === "entity.deleted") return system.reads.some((type) => has.has(type));
	if (event.component && system.reads.includes(event.component)) return true;
	return system.reads.every((type) => has.has(type));
}
