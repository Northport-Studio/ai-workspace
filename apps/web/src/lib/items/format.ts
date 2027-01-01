/**
 * Items, in words and marks (sub-plan W 2.1, 2.2; steps W6, W8): how a status, a priority and an agent's state are
 * drawn, which stored status a board column writes, and the queries of the Items app's views. Pure: the list, the
 * board and the item page read it, and so do the catalog stories.
 */
import { timeAgo } from "@yard/shared";
import type { ItemStatus, ItemStoredStatus, ItemSummary } from "@yard/shared/contract";
import { ITEM_GROUPS, type ItemPriority } from "@yard/shared/item";
import type { IconName } from "@yard/shared/ui";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

/** A status's mark: the icon in its colour, and its name. */
export interface StatusMark {
	icon: IconName;
	tone: Tone;
	label: string;
}

export const STATUS_MARKS: Record<ItemStatus, StatusMark> = {
	needs_you: { icon: "circle-alert", tone: "warning", label: "Needs you" },
	agents_working: { icon: "loader-circle", tone: "accent", label: "Agents working" },
	queued: { icon: "clock", tone: "info", label: "Queued" },
	planned: { icon: "circle-dashed", tone: "neutral", label: "Planned" },
	done: { icon: "circle-check", tone: "success", label: "Done" },
};

export const statusMark = (status: ItemStatus): StatusMark => STATUS_MARKS[status];

/** The list's group order (the same as the board's columns). */
export const STATUS_ORDER: readonly ItemStatus[] = ITEM_GROUPS.map((g) => g.id);

/** Why an item has its status, as its row says it ("Waiting for your answer"). */
const REASONS: Record<string, string> = {
	marked_done: "Marked done",
	marked_dropped: "Dropped",
	merged: "Merged",
	closed: "Closed",
	dropped: "Dropped",
	task_done: "Done",
	task_dropped: "Dropped",
	awaiting_input: "Waiting for your answer",
	error: "The agent stopped on an error",
	plan_approval: "Plan to approve",
	conflict: "Conflict to resolve",
	running: "Agent running",
	background: "Background work",
	run_active: "A run is going",
	queued: "Waiting for an agent",
	held: "Held by a usage limit",
	review: "Ready for review",
	ready_to_merge: "Ready to merge",
	planned: "Planned",
	not_started: "Not started",
	idle: "Idle",
};

export const reasonLabel = (reason: string): string => REASONS[reason] ?? reason.replace(/_/g, " ");

/** A priority's mark; `none` draws nothing. */
export const PRIORITY_MARKS: Record<ItemPriority, { icon: IconName | null; tone: Tone; label: string }> = {
	none: { icon: null, tone: "neutral", label: "No priority" },
	low: { icon: "signal-low", tone: "neutral", label: "Low" },
	medium: { icon: "signal-medium", tone: "neutral", label: "Medium" },
	high: { icon: "signal-high", tone: "warning", label: "High" },
	urgent: { icon: "triangle-alert", tone: "danger", label: "Urgent" },
};

/** The agent's state as a badge; null when there is nothing to say (no agent, or idle). */
export function agentBadge(state: ItemSummary["agentState"]): { label: string; tone: Tone; pulse: boolean } | null {
	switch (state) {
		case "running":
			return { label: "Working", tone: "accent", pulse: true };
		case "background":
			return { label: "Background", tone: "info", pulse: true };
		case "awaiting_input":
			return { label: "Asks you", tone: "warning", pulse: false };
		case "error":
			return { label: "Error", tone: "danger", pulse: false };
		case "queued":
			return { label: "Queued", tone: "info", pulse: false };
		default:
			return null;
	}
}

/** What a drop in a board column writes (`POST /items/{id}/move`): a person's move, which never starts an agent. */
export const COLUMN_MOVES: Record<ItemStatus, ItemStoredStatus> = {
	needs_you: "review",
	agents_working: "working",
	queued: "queued",
	planned: "planned",
	done: "done",
};

/** What the item's stored status was before a move, so Undo can put it back: an override, or derived again (null). */
export const storedBefore = (item: Pick<ItemSummary, "statusOverride">): ItemStoredStatus | null => item.statusOverride;

/** The status an item shows right after a person moves it, before the server's answer. */
export function statusAfterMove(stored: ItemStoredStatus | null, fallback: ItemStatus): ItemStatus {
	switch (stored) {
		case "done":
		case "dropped":
			return "done";
		case "planned":
			return "planned";
		case "queued":
			return "queued";
		case "working":
			return "agents_working";
		case "review":
			return "needs_you";
		default:
			return fallback;
	}
}

/** "Moved SHED-36 to Agents working". */
export const movedLabel = (key: string, to: ItemStatus): string => `Moved ${key} to ${statusMark(to).label}`;

/** The Items app's views (`places.ts` lists mine, active and backlog) and the built-in ones the list understands. */
export interface ItemsView {
	id: string;
	label: string;
	/** Filter tokens (`item/query.ts`) put before what the person types. */
	q: string;
	layout: "list" | "board";
	/** Only these groups are shown. */
	groups?: readonly ItemStatus[];
}

export const ITEMS_VIEWS: readonly ItemsView[] = [
	{ id: "", label: "All items", q: "", layout: "list" },
	{ id: "mine", label: "My items", q: "assignee:me", layout: "list" },
	{ id: "active", label: "Active", q: "status:needs_you,agents_working,queued", layout: "list" },
	{ id: "backlog", label: "Backlog", q: "status:planned", layout: "list" },
	{ id: "needs-you", label: "Needs you", q: "status:needs_you", layout: "list" },
	{ id: "done", label: "Done", q: "status:done", layout: "list" },
	{ id: "archived", label: "Archived", q: "is:deleted", layout: "list" },
	{ id: "board", label: "Board", q: "", layout: "board" },
];

/**
 * The view an address asks for (`?view=`); unknown ids read as All items. Cross-project views and folds (W21, W23,
 * W24) add theirs through `extraViews` without this file knowing them.
 */
export function viewOf(id: string | null | undefined, extraViews: readonly ItemsView[] = []): ItemsView {
	const all = [...ITEMS_VIEWS, ...extraViews];
	return all.find((v) => v.id === (id ?? "")) ?? ITEMS_VIEWS[0]!;
}

/** The query the API gets: the view's tokens, then what the person typed. */
export const queryOf = (view: ItemsView, typed: string): string => [view.q, typed.trim()].filter(Boolean).join(" ");

/** `/{org}/{scope}/items/{KEY-n}`. */
export const itemHref = (org: string, scope: string, key: string, tab?: string | null): string => `/${org}/${scope}/items/${key}${tab ? `?tab=${tab}` : ""}`;

/** A label's stored colour (1–10) as Pane's label token. */
export const labelColor = (color: number): string => `var(--label-${Math.min(10, Math.max(1, Math.round(color) || 1))})`;

/** "run #1201 · gpu-box": an item's latest run and where it ran; null without one. */
export const runLabel = (run: ItemSummary["run"]): string | null => (run ? [`run #${run.number}`, run.machine].filter(Boolean).join(" · ") : null);

/** "3m", "2h", "4d", then the date, for a row's updated time. */
export const shortAgo = (iso: string, now = Date.now()): string => timeAgo(iso, { now, round: Math.round, suffix: "", recent: "now", dateFrom: 14 });

/**
 * `shortAgo` for the list's narrow last column: the date has no year ("Oct 4"), and from a year on it is the years
 * ("2y"). The row's tooltip has the full time.
 */
export function rowAgo(iso: string, now = Date.now()): string {
	const days = (now - Date.parse(iso)) / 86_400_000;
	if (days >= 365) return `${Math.floor(days / 365)}y`;
	if (Math.round(days) < 14 || Number.isNaN(days)) return shortAgo(iso, now);
	return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Changed lines for the list's fixed column: 1240, then "12k". */
export const rowCount = (lines: number): string => (lines < 10_000 ? String(lines) : `${Math.round(lines / 1000)}k`);

/**
 * What an item drags as, and the link zone's key on its page. The entity store has no `item` kind yet: an item that
 * still follows its container is that container (`project:<id>`), one with a task is that task; one with neither
 * drags only as text.
 */
export function itemEntity(item: { containerId?: string | null; taskId?: string | null }): { kind: "project" | "task"; id: string } | null {
	if (item.containerId) return { kind: "project", id: item.containerId };
	if (item.taskId) return { kind: "task", id: item.taskId };
	return null;
}
