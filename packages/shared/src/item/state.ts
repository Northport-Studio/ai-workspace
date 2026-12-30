/**
 * Item state rules (sub-plan W 3.1, step W1), pure. The derived status every list groups by is `deriveItemStatus`
 * (`status.ts`); this file holds what sits around it:
 *
 * - the five list groups, their order and labels, and grouping a list with counts;
 * - who moves the stored status: agent events (turn start → working, awaiting input → review, merged → done) unless a
 *   person moved the item by hand after the last agent event, in which case the person's status stays (the row still
 *   shows the agent state). A manual move never writes `agent_state`, never makes a queue entry, never calls the chat
 *   engine: `manualMove` returns only the status fields;
 * - item keys (`SHED-41`) and priorities (stored as an int, named in the contract).
 */
import { deriveItemStatus, type DerivedItemStatus, type ItemQueueEntry, type ItemRun, type ItemStatus, type ItemStatusInput, type ItemStatusOverride, type ItemStoredStatus } from "./status.ts";

/** The list groups in the order lists show them. */
export const ITEM_GROUPS: readonly { id: ItemStatus; label: string }[] = [
	{ id: "needs_you", label: "Needs you" },
	{ id: "agents_working", label: "Agents working" },
	{ id: "queued", label: "Queued" },
	{ id: "planned", label: "Planned" },
	{ id: "done", label: "Done" },
];

export const groupLabel = (status: ItemStatus): string => ITEM_GROUPS.find((g) => g.id === status)!.label;

/** What grouping reads of one item: its fields, its queue entries and its live runs. */
export interface GroupableItem {
	state: ItemStatusInput;
	queue?: readonly ItemQueueEntry[];
	runs?: readonly ItemRun[];
}

export const itemGroup = (item: GroupableItem): DerivedItemStatus => deriveItemStatus(item.state, item.queue ?? [], item.runs ?? []);

/** Splits a list into the five groups, in order, each with its count. Empty groups are kept (count 0) so heads stay put. */
export function groupItems<T>(items: readonly T[], statusOf: (item: T) => ItemStatus): { id: ItemStatus; label: string; count: number; items: T[] }[] {
	const groups = ITEM_GROUPS.map((g) => ({ ...g, count: 0, items: [] as T[] }));
	const at = new Map(groups.map((g) => [g.id, g]));
	for (const item of items) {
		const group = at.get(statusOf(item))!;
		group.items.push(item);
		group.count++;
	}
	return groups;
}

// ---- Who moves the stored status ----

/** Agent events that move `item.status` (W 3.1). */
export type AgentStatusEvent = "turn_started" | "awaiting_input" | "turn_ended" | "merged" | "queued" | "error";

/** The stored status an agent event asks for; null when the event leaves the status alone. */
export function statusForAgentEvent(event: AgentStatusEvent): ItemStoredStatus | null {
	switch (event) {
		case "turn_started":
			return "working";
		case "awaiting_input":
			return "review";
		case "merged":
			return "done";
		case "queued":
			return "queued";
		// The row shows the error through `agent_state`; the status does not move.
		case "turn_ended":
		case "error":
			return null;
	}
}

/** The stored status fields of an item, and when the last agent event touched it. */
export interface ItemStatusFields {
	status: ItemStoredStatus | null;
	/** Who moved it by hand; null when the last move was an agent's (or nobody's). */
	statusSetBy: string | null;
	statusSetAt: Date | string | null;
	/** When an agent event last moved (or tried to move) the status. */
	agentEventAt: Date | string | null;
}

const time = (t: Date | string | null): number => (t === null ? Number.NEGATIVE_INFINITY : typeof t === "string" ? Date.parse(t) : t.getTime());

/** True when a person's move is newer than the last agent event: agent events then leave the status alone. */
export const personMovedLast = (fields: Pick<ItemStatusFields, "statusSetBy" | "statusSetAt" | "agentEventAt">): boolean =>
	fields.statusSetBy !== null && time(fields.statusSetAt) > time(fields.agentEventAt);

/**
 * An agent event arrived at `at`: the status fields after it. A person's move after the last agent event wins: their
 * status stays, and the suppressed event is not recorded, so it keeps winning against later agent events too. It
 * ends when a person moves the item again or starts work on it (`startedByPerson`, W4), which hands the status back to
 * the agents.
 */
export function applyAgentEvent(fields: ItemStatusFields, event: AgentStatusEvent, at: Date): ItemStatusFields {
	if (personMovedLast(fields)) return fields;
	const wanted = statusForAgentEvent(event);
	if (wanted === null) return { ...fields, agentEventAt: at };
	return { status: wanted, statusSetBy: null, statusSetAt: at, agentEventAt: at };
}

/** A person started (or restarted) work on the item: agent events move its status again. */
export const startedByPerson = (fields: ItemStatusFields, at: Date): ItemStatusFields => ({ ...fields, statusSetBy: null, agentEventAt: at });

/**
 * A person moved the item to `status` by hand (board drag, status menu). Only the status fields change: no agent
 * state, no queue entry, no chat. `ItemStatusOverride` is what the item table stores of it (D 3.2): `done`, `dropped`,
 * `planned`; a move to `working`, `queued` or `review` stores the status with no override (the derived status decides).
 */
export function manualMove(status: ItemStoredStatus, by: string, at: Date): ItemStatusFields & { statusOverride: ItemStatusOverride | null } {
	return { status, statusSetBy: by, statusSetAt: at, agentEventAt: null, statusOverride: overrideFor(status) };
}

/** The `status_override` a stored status is kept as on the item table. */
export const overrideFor = (status: ItemStoredStatus | null): ItemStatusOverride | null => (status === "done" || status === "dropped" || status === "planned" ? status : null);

/**
 * The status a person's move keeps showing while agents keep working: `deriveItemStatus` with the person's status
 * winning over the agent's unless the agent is active (then the row shows it in Agents working with the person's
 * status beside it). Precedence is `deriveItemStatus`'s: Done by a person beats everything.
 */
export function statusAfterMove(state: ItemStatusInput, fields: Pick<ItemStatusFields, "status">, queue: readonly ItemQueueEntry[] = [], runs: readonly ItemRun[] = []): DerivedItemStatus {
	return deriveItemStatus({ ...state, status: fields.status ?? state.status ?? null, statusOverride: overrideFor(fields.status ?? null) ?? state.statusOverride ?? null }, queue, runs);
}

// ---- Keys and priorities ----

/** `SHED-41`. */
export const itemKey = (projectKey: string | null, number: number): string => `${projectKey ?? "ITEM"}-${number}`;

/** `SHED-41` → `{ key: "SHED", number: 41 }`; null for anything else. Lower case is read too. */
export function parseItemKey(text: string): { key: string; number: number } | null {
	const m = /^([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,9})$/.exec(text.trim());
	if (!m) return null;
	const number = Number(m[2]);
	return number > 0 ? { key: m[1]!.toUpperCase(), number } : null;
}

export const ITEM_PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type ItemPriority = (typeof ITEM_PRIORITIES)[number];

/** `item.priority` is an int (0 none … 4 urgent); null reads as none. */
export const priorityName = (value: number | null | undefined): ItemPriority => ITEM_PRIORITIES[Math.max(0, Math.min(4, Math.trunc(value ?? 0)))]!;
export const priorityValue = (name: ItemPriority): number => ITEM_PRIORITIES.indexOf(name);
