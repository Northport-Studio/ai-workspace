/**
 * The board (sub-plan W 2.2, step W8; round 3 issues-board): the list's rows in four columns with the list's own words,
 * Planned, Agents working (queued work under a "Queued" sub-header), Needs you and Done, each saying in a line what
 * belongs in it. A drop (pointer, or Space, arrows, Space;
 * ⇧←/⇧→ on a card) writes the column's stored status only (`COLUMN_MOVES`): no agent starts or stops, the toast says
 * so and offers Undo, and the column's drop pill says it while dragging. A column folds, takes a limit (marked full
 * over it; both kept in local storage) and the Planned column adds an item. On a phone one column shows at a time
 * (`phoneColumn`). With `deps` the board also reads who is on each card and what its agent is doing (`board-api.ts`):
 * the agents strip above the columns and each card's agent, person, run line and inline action.
 */
import type { ItemStatus, ItemSummary, Run } from "@yard/shared/contract";
import type { AgentMarkData, IconName, KanbanCard, KanbanColumn } from "@yard/shared/ui";
// The marks straight from their module: the UI barrel pulls in every component.
import { agentMarkFor, agentName } from "@yard/shared/ui/objects/agent-mark.ts";
import { EMPTY_ROSTER, type BoardDeps, type BoardRoster } from "./board-api.ts";
import { COLUMN_MOVES, reasonLabel, shortAgo } from "./format.ts";
import type { ItemsListState } from "./items.svelte.ts";

export type BoardColumnId = "planned" | "working" | "review" | "shipped";

interface BoardColumnDef {
	id: BoardColumnId;
	title: string;
	/** What belongs in it, in one line under its title. */
	about: string;
	icon: IconName;
	/** The derived statuses the column shows, in order. */
	statuses: readonly ItemStatus[];
	/** The status a drop in the column moves an item to. */
	move: ItemStatus;
}

export const BOARD_COLUMNS: readonly BoardColumnDef[] = [
	{ id: "planned", title: "Planned", about: "Nobody has started on it", icon: "circle-dashed", statuses: ["planned"], move: "planned" },
	{ id: "working", title: "Agents working", about: "An agent is on it, or it waits for one", icon: "loader-circle", statuses: ["agents_working", "queued"], move: "agents_working" },
	{ id: "review", title: "Needs you", about: "A person reviews, answers or approves", icon: "circle-alert", statuses: ["needs_you"], move: "needs_you" },
	{ id: "shipped", title: "Done", about: "Merged, closed or marked done", icon: "circle-check", statuses: ["done"], move: "done" },
];

const COLUMN_IDS = BOARD_COLUMNS.map((c) => c.id);
export const columnOf = (status: ItemStatus): BoardColumnId => BOARD_COLUMNS.find((c) => c.statuses.includes(status))?.id ?? "planned";

/** Cards a long column shows before its "Show N more". */
export const COLUMN_CAP = 8;
const CAPPED: readonly BoardColumnId[] = ["planned", "shipped"];

/** What a card says under its title: an icon, the words, a time and the action it offers. */
export interface CardStep {
	icon: IconName | null;
	text: string;
	time?: string;
	/** The inline action (opens the item at the place to act). */
	action?: { label: string; primary: boolean };
	/** Words only (a done or planned card): dimmer. */
	quiet?: boolean;
}

export interface BoardCard extends KanbanCard {
	column: BoardColumnId;
	key: string;
	title: string;
	item: ItemSummary;
	/** Waiting for an agent (under the "Queued" sub-header, lighter). */
	queued: boolean;
	/** The first queued card of its column: the sub-header goes before it. */
	firstQueued: boolean;
	agent: (AgentMarkData & { title: string }) | null;
	agentLabel: string | null;
	person: string | null;
	step: CardStep | null;
	/** Run progress, 0–100; null without one; -1 while running with no measure (indeterminate). */
	progress: number | null;
}

/** One agent in the strip: how busy it is. */
export interface BoardAgent {
	provider: string;
	name: string;
	mark: AgentMarkData & { title: string };
	running: number;
	queued: number;
	text: string;
}

interface BoardPrefs {
	collapsed: BoardColumnId[];
	limits: Partial<Record<BoardColumnId, number>>;
}

const PREFS_KEY = "yard.items.board:";
const REFRESH_MS = 15_000;
const WEEK_MS = 7 * 24 * 3_600_000;

const minutes = (iso: string | null, now: number) => (iso ? `${Math.max(1, Math.round((now - Date.parse(iso)) / 60_000))} min` : undefined);
const day = (iso: string) => new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric" });

export class BoardState {
	prefs = $state.raw<BoardPrefs>({ collapsed: [], limits: {} });
	/** The column a phone shows. */
	phoneColumn = $state<BoardColumnId>("review");
	/** The card the keyboard is on (⇧←/⇧→ move it). */
	focused = $state<string | null>(null);
	/** Who is on the cards and what the agents are doing. */
	roster = $state.raw<BoardRoster>(EMPTY_ROSTER);
	/** Capped columns opened past their first cards. */
	expanded = $state.raw<ReadonlySet<BoardColumnId>>(new Set());
	#scope = "";
	#loadedAt = 0;
	#seq = 0;
	readonly list: ItemsListState;
	readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
	readonly deps: BoardDeps | null;

	constructor(list: ItemsListState, storage: Pick<Storage, "getItem" | "setItem"> | null = null, deps: BoardDeps | null = null) {
		this.list = list;
		this.storage = storage;
		this.deps = deps;
	}

	/** Each item's latest agent run (a running or queued one first). */
	readonly #runs = $derived.by(() => {
		const by = new Map<string, Run>();
		for (const run of this.roster.runs) {
			if (!run.itemId) continue;
			const had = by.get(run.itemId);
			const live = run.status === "running" || run.status === "queued";
			if (!had || (live && had.status !== "running" && had.status !== "queued")) by.set(run.itemId, run);
		}
		return by;
	});

	readonly #providers = $derived(new Map(this.roster.accounts.map((a) => [a.id, a.provider])));

	#machine(run: Run): string | null {
		if (run.machineId) return this.roster.machines.find((m) => m.id === run.machineId)?.name ?? null;
		if (run.location === "remote") return "Remote";
		if (run.location === "web") return "Web";
		return null;
	}

	#card(item: ItemSummary, now: number): BoardCard {
		const run = this.#runs.get(item.id);
		const named = item.assigneeAgentId ? this.roster.agents.find((a) => a.id === item.assigneeAgentId) : undefined;
		const provider = (run?.agentAccountId && this.#providers.get(run.agentAccountId)) || named?.provider || null;
		const agent = provider ? agentMarkFor(provider) : null;
		const agentLabel = named?.name ?? (provider ? agentName(provider) : null);
		const person = item.assigneeUserId ? (this.roster.members.find((m) => m.id === item.assigneeUserId)?.name ?? null) : null;
		const column = columnOf(item.status);
		const queued = item.status === "queued";
		let step: CardStep | null = null;
		let progress: number | null = null;
		if (item.status === "agents_working") {
			const where = run ? this.#machine(run) : null;
			const total = (run?.testsPassed ?? 0) + (run?.testsFailed ?? 0);
			const what = run && total > 0 ? `Running tests ${run.testsPassed ?? 0} of ${total}` : run ? `Run #${run.number}` : reasonLabel(item.statusReason);
			step = { icon: "loader-circle", text: [what, where].filter(Boolean).join(" · "), time: minutes(run?.startedAt ?? null, now) };
			progress = run && total > 0 ? Math.round(((run.testsPassed ?? 0) / total) * 100) : -1;
		} else if (queued) {
			step = { icon: null, text: "", time: item.statusReason === "held" ? reasonLabel("held") : "next free slot" };
		} else if (item.status === "needs_you") {
			const ago = shortAgo(item.updatedAt, now);
			const asks = (icon: IconName, text: string, label: string, primary = false): CardStep => ({ icon, text, time: ago, action: { label, primary } });
			switch (item.statusReason) {
				case "awaiting_input":
					step = asks("message-circle-question", `${agentLabel ?? "The agent"} has a question`, "Answer");
					break;
				case "plan_approval":
					step = asks("list-todo", reasonLabel("plan_approval"), "Approve");
					break;
				case "review":
				case "ready_to_merge":
					step = asks("git-pull-request", reasonLabel(item.statusReason), "Review", true);
					break;
				case "conflict":
					step = asks("git-merge", reasonLabel("conflict"), "Resolve");
					break;
				case "error":
					step = asks("circle-x", reasonLabel("error"), "Open");
					break;
				default:
					step = asks("hand", reasonLabel(item.statusReason), "Open");
			}
		} else if (item.status === "done") {
			const dropped = item.statusReason === "task_dropped";
			const who = person ? `Done by ${person}` : agentLabel ? `Shipped by ${agentLabel}` : "Done";
			step = { icon: dropped ? "circle-x" : agent ? "git-merge" : "circle-check", text: dropped ? "Dropped" : who, time: day(item.updatedAt), quiet: true };
		}
		return { id: item.id, column, key: item.key, title: item.title, item, queued, firstQueued: false, agent, agentLabel, person, step, progress };
	}

	/** Every loaded item as a card; in Agents working the running cards come before the queued ones. */
	readonly all = $derived.by((): BoardCard[] => {
		const now = Date.now();
		const made = this.list.items.map((item) => this.#card(item, now));
		const ordered = [...made.filter((c) => !c.queued), ...made.filter((c) => c.queued)];
		let seen = false;
		return ordered.map((c) => {
			const first = c.queued && !seen;
			if (c.queued) seen = true;
			return { ...c, firstQueued: first };
		});
	});

	/** The cards the board draws: a capped column shows its first `COLUMN_CAP` until opened. */
	readonly cards = $derived.by((): BoardCard[] => {
		const shown = new Map<BoardColumnId, number>();
		return this.all.filter((c) => {
			const n = (shown.get(c.column) ?? 0) + 1;
			shown.set(c.column, n);
			return !CAPPED.includes(c.column) || this.expanded.has(c.column) || n <= COLUMN_CAP;
		});
	});

	/** How many cards a column holds past what it shows (counting items not loaded yet). */
	hidden(column: string): number {
		const col = this.columns.find((c) => c.id === column);
		const drawn = this.cards.filter((c) => c.column === column).length;
		return Math.max(0, (col?.count ?? drawn) - drawn);
	}

	/** "Show N more": opens a capped column and reads the next page when the column holds more than is loaded. */
	async showMore(column: string): Promise<void> {
		const id = column as BoardColumnId;
		const opened = this.expanded.has(id);
		if (!opened) this.expanded = new Set([...this.expanded, id]);
		const loaded = this.all.filter((c) => c.column === id).length;
		if ((opened || loaded <= COLUMN_CAP) && this.list.nextCursor) await this.list.more();
	}

	readonly columns = $derived.by(() => {
		const counts = this.list.counts;
		const sum = (statuses: readonly ItemStatus[]) => statuses.reduce((n, s) => n + (counts[s] ?? 0), 0);
		const now = Date.now();
		const week = this.list.items.filter((i) => i.status === "done" && now - Date.parse(i.updatedAt) < WEEK_MS).length;
		return BOARD_COLUMNS.map((def): KanbanColumn => {
			const queued = def.id === "working" ? (counts.queued ?? 0) : 0;
			const note = def.id === "working" && queued ? `${queued} queued` : def.id === "shipped" && week ? `${week} this week` : undefined;
			return {
				id: def.id,
				title: def.title,
				about: def.about,
				icon: def.icon,
				count: sum(def.statuses),
				note,
				hint: `Move to ${def.title} by hand · no agent starts`,
				wip: this.prefs.limits[def.id],
				collapsed: this.prefs.collapsed.includes(def.id),
			};
		});
	});

	/** Columns over their limit. */
	readonly full = $derived(new Set(this.columns.filter((col) => col.wip != null && this.all.filter((c) => c.column === col.id).length > col.wip).map((col) => col.id)));

	/** The agents strip: each agent the org has, busy ones first. */
	readonly agents = $derived.by((): BoardAgent[] => {
		const providers = new Set<string>([...this.roster.accounts.map((a) => a.provider), ...this.roster.agents.map((a) => a.provider)]);
		const live = this.roster.runs.filter((r) => r.status === "running" || r.status === "queued");
		const providerOf = (r: Run) => (r.agentAccountId ? this.#providers.get(r.agentAccountId) : undefined);
		for (const r of live) {
			const p = providerOf(r);
			if (p) providers.add(p);
		}
		return [...providers]
			.map((provider): BoardAgent => {
				const mine = live.filter((r) => providerOf(r) === provider);
				const running = mine.filter((r) => r.status === "running");
				const queued = mine.length - running.length;
				const where = running.map((r) => this.#machine(r)).find(Boolean);
				const text = running.length ? [`${running.length} running`, where].filter(Boolean).join(" · ") : queued ? `${queued} queued` : "idle";
				return { provider, name: agentName(provider), mark: agentMarkFor(provider), running: running.length, queued, text };
			})
			.sort((a, b) => b.running - a.running || b.queued - a.queued);
	});

	/** Reads the board's folds and limits for a scope, and who is on its cards. */
	restore(scope: string): void {
		if (scope === this.#scope) return;
		this.#scope = scope;
		this.expanded = new Set();
		try {
			const raw = this.storage?.getItem(PREFS_KEY + scope);
			const parsed = raw ? (JSON.parse(raw) as Partial<BoardPrefs>) : {};
			const limits: BoardPrefs["limits"] = {};
			for (const [id, n] of Object.entries(parsed.limits ?? {})) if (COLUMN_IDS.includes(id as BoardColumnId) && typeof n === "number") limits[id as BoardColumnId] = n;
			this.prefs = { collapsed: (parsed.collapsed ?? []).filter((id) => COLUMN_IDS.includes(id)), limits };
		} catch {
			this.prefs = { collapsed: [], limits: {} };
		}
		void this.refresh(true);
	}

	/** Reads the roster again (at most every 15 s unless forced); a part that fails stays empty. */
	async refresh(force = false): Promise<void> {
		const { org, project } = this.list.scope();
		if (!this.deps || !org) return;
		if (!force && Date.now() - this.#loadedAt < REFRESH_MS) return;
		this.#loadedAt = Date.now();
		const seq = ++this.#seq;
		try {
			const roster = await this.deps.roster(org, project);
			if (seq === this.#seq) this.roster = roster;
		} catch {
			// Unreadable: the cards draw without who is on them.
		}
	}

	#save(prefs: BoardPrefs): void {
		this.prefs = prefs;
		try {
			this.storage?.setItem(PREFS_KEY + (this.#scope || "all"), JSON.stringify(prefs));
		} catch {
			// Storage off: the prefs hold for this page.
		}
	}

	collapse(column: string, collapsed: boolean): void {
		const id = column as BoardColumnId;
		const rest = this.prefs.collapsed.filter((c) => c !== id);
		this.#save({ ...this.prefs, collapsed: collapsed ? [...rest, id] : rest });
	}

	/** A column's work-in-progress limit; null takes it away. */
	setLimit(column: string, limit: number | null): void {
		const id = column as BoardColumnId;
		const limits = { ...this.prefs.limits };
		if (limit == null || !Number.isFinite(limit) || limit < 1) delete limits[id];
		else limits[id] = Math.round(limit);
		this.#save({ ...this.prefs, limits });
	}

	/** A drop: the card's item moves by hand to the column's stored status. */
	async drop(cardId: string, column: string): Promise<boolean> {
		const card = this.all.find((c) => c.id === cardId);
		const def = BOARD_COLUMNS.find((c) => c.id === column);
		if (!card || !def || card.column === def.id) return false;
		const moved = await this.list.move([card.key], COLUMN_MOVES[def.move], `Moved ${card.key} to ${def.title} · Moved by hand · no agent starts`);
		if (moved > 0) void this.refresh();
		return moved > 0;
	}

	/** ⇧←/⇧→: the focused card to the column before or after its own. */
	async shift(cardId: string, by: -1 | 1): Promise<boolean> {
		const card = this.all.find((c) => c.id === cardId);
		if (!card) return false;
		const to = COLUMN_IDS[COLUMN_IDS.indexOf(card.column) + by];
		return to ? this.drop(cardId, to) : false;
	}

	/** The board's own keys (⇧←/⇧→ on the focused card); the Kanban keeps Space and arrows. */
	keydown(event: Pick<KeyboardEvent, "key" | "shiftKey">): boolean {
		if (!event.shiftKey || !this.focused) return false;
		if (event.key === "ArrowLeft") return void this.shift(this.focused, -1), true;
		if (event.key === "ArrowRight") return void this.shift(this.focused, 1), true;
		return false;
	}

	pickPhoneColumn(id: BoardColumnId): void {
		this.phoneColumn = id;
	}
}
