/**
 * The Items list (sub-plan W 2.1, step W6): a scope's items (one project's, or with `all` every project the person can
 * open), grouped by status in the list's order, each group folding (kept per scope in local storage), filtered by the
 * view's tokens and what the person types. The keyboard of 2.1 (J/K or arrows move, ↵ opens the split detail, ⇧↵ the
 * page, X selects, ⌘A all, Esc clears, C a new item, / the filter) and the bulk bar's actions work on it. Moves are a
 * person's (`ItemMove`), never start an agent, and go on the Undo stack. The board (`board.svelte.ts`) reads the same
 * rows.
 *
 * Nothing moves by itself while the list is looked at: a realtime `item.*` event refreshes the rows where they stand
 * (`refresh`), each in the group it was read in, and `held` counts what would move, come or go. `arrange` (the
 * list's "Updated order") puts them in their places; so does reading the list again (another view, coming back). What
 * the person does themselves (a move, a new item) shows where it belongs at once.
 */
import type { Item, ItemCreate, ItemList, ItemQuery, ItemStatus, ItemStoredStatus, ItemSummary } from "@yard/shared/contract";
import type { BulkSpec } from "#lib/patterns/selection.svelte.ts";
import { bulkActions, Selection } from "#lib/patterns/selection.svelte.ts";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { ITEM_PRIORITIES } from "@yard/shared/item";
import { recall, remember } from "#lib/state/recall.ts";
import { COLUMN_MOVES, movedLabel, PRIORITY_MARKS, queryOf, STATUS_MARKS, STATUS_ORDER, statusAfterMove, viewOf, type ItemsView } from "./format.ts";

/** What the list's groups are (the head's Group by menu): the agent state (the status), the agent, the person, the priority or none. */
export type ItemsGroupBy = "status" | "agent" | "person" | "priority" | "none";
export const GROUP_BY: readonly { id: ItemsGroupBy; label: string }[] = [
	{ id: "status", label: "Agent state" },
	{ id: "agent", label: "Agent" },
	{ id: "person", label: "Person" },
	{ id: "priority", label: "Priority" },
	{ id: "none", label: "No grouping" },
];

/** Where the list reads: the org, and the project (null: every project of the org). */
export interface ItemsScope {
	org: string | null;
	project: string | null;
}

/** What the list reads and calls: the API in the app (`items-api.ts`), fakes in tests. */
export interface ItemsDeps {
	list(scope: { org: string; project: string | null }, query: ItemQuery): Promise<ItemList>;
	create(project: string, body: ItemCreate): Promise<Item>;
	move(id: string, status: ItemStoredStatus | null): Promise<Item>;
	remove(id: string): Promise<Item>;
	restore(id: string): Promise<Item>;
	/** Follows a project's `item.*` events; returns what stops it. */
	follow?(project: string, onchange: () => void): () => void;
	undo?: { push(entry: UndoEntry, opts?: { toast?: boolean }): void };
	toast?: (text: string, tone?: "default" | "error") => void;
	storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

export interface ItemGroupRows {
	/** A status, or with another grouping its key (`priority:high`, `agent:claude`, `person:<user id>`, `all`). */
	id: string;
	/** The status the group is, when the list is grouped by status: its quick add makes items in it. */
	status: ItemStatus | null;
	label: string;
	count: number;
	collapsed: boolean;
	items: ItemSummary[];
}

const PAGE = 100;
/** The most rows one read may ask for (the API's limit). */
const MAX_READ = 200;
const COLLAPSE_KEY = "yard.items.collapsed:";
const GROUP_BY_KEY = "yard.items.groupBy:";
const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

export class ItemsListState {
	items = $state.raw<ItemSummary[]>([]);
	/** Counts per status for the whole filter (the API's groups). */
	counts = $state.raw<Partial<Record<ItemStatus, number>>>({});
	total = $state(0);
	nextCursor = $state<string | null>(null);
	/** Filter tokens the API did not understand: shown as broken chips. */
	invalid = $state.raw<string[]>([]);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** What the person typed in the filter. */
	typed = $state("");
	view = $state.raw<ItemsView>(viewOf(""));
	/** The row the keyboard is on. */
	focused = $state<string | null>(null);
	/** The row shown in the split detail (`?item=KEY-n`): its key. */
	open = $state<string | null>(null);
	collapsed = $state.raw<ReadonlySet<string>>(new Set());
	/** What the groups are (kept per scope). */
	groupBy = $state<ItemsGroupBy>("status");
	/**
	 * The names the Agent and Person groupings read, the page's: an item's agent (from its box) and a person's name
	 * (the org's members). Without them those groups read "No agent" and the user id.
	 */
	names = $state.raw<{ agent?: (item: ItemSummary) => string | null; person?: (userId: string) => string }>({});
	/** The bulk action going through the selection now. */
	running = $state<string | null>(null);
	/** The quick add's draft, and which group it opens in. */
	adding = $state<ItemStatus | null>(null);
	readonly selection = new Selection<string>();

	/** Live changes stay in place until `arrange` (the list); off, they show where they belong at once (the board). */
	holds = true;
	/** How many rows would move, come or go if the list were arranged now. */
	held = $state(0);
	/** The rows that left the filter or were deleted since the list was read: still shown, dimmed, until `arrange`. */
	left = $state.raw<ReadonlySet<string>>(new Set());
	/** The group each row was read in, where that is no longer its status. */
	#places = $state.raw<ReadonlyMap<string, ItemStatus>>(new Map());
	/** The newest answer, applied whole by `arrange`. */
	#newest: ItemList | null = null;

	#request = 0;
	#refresh = 0;
	#scopeKey = "";

	constructor(
		readonly deps: ItemsDeps,
		readonly scope: () => ItemsScope,
	) {}

	/** The rows, grouped in the list's order; the view's groups only when it names some. */
	readonly groups = $derived.by((): ItemGroupRows[] => {
		const only = this.view.groups;
		if (this.groupBy === "status") {
			return STATUS_ORDER.filter((id) => !only || only.includes(id))
				.map((id) => {
					const items = this.items.filter((item) => this.#placeOf(item) === id);
					return { id, status: id, label: STATUS_MARKS[id].label, count: this.counts[id] ?? items.length, collapsed: this.collapsed.has(id), items };
				})
				.filter((group) => group.items.length > 0 || (group.count > 0 && !this.typed));
		}
		const rows = only ? this.items.filter((item) => only.includes(this.#placeOf(item))) : this.items;
		if (this.groupBy === "none") {
			const id = "all";
			return rows.length ? [{ id, status: null, label: "All items", count: only ? rows.length : Math.max(this.total, rows.length), collapsed: this.collapsed.has(id), items: rows }] : [];
		}
		// The other groupings are of the rows read so far (the API counts by status only): a group's count is its rows.
		const buckets = new Map<string, { label: string; items: ItemSummary[] }>();
		for (const item of rows) {
			const [id, label] = this.#bucketOf(item);
			const bucket = buckets.get(id) ?? buckets.set(id, { label, items: [] }).get(id)!;
			bucket.items.push(item);
		}
		const ids = [...buckets.keys()];
		if (this.groupBy === "priority") ids.sort((a, b) => ITEM_PRIORITIES.indexOf(b.slice(9) as never) - ITEM_PRIORITIES.indexOf(a.slice(9) as never));
		else ids.sort((a, b) => Number(a.endsWith(":")) - Number(b.endsWith(":"))); // "No agent" / "No one" last
		return ids.map((id) => {
			const bucket = buckets.get(id)!;
			return { id, status: null, label: bucket.label, count: bucket.items.length, collapsed: this.collapsed.has(id), items: bucket.items };
		});
	});

	/** The status a row is listed under: its own, or the one it had when the list was arranged. */
	#placeOf(item: Pick<ItemSummary, "id" | "status">): ItemStatus {
		return this.#places.get(item.id) ?? item.status;
	}

	/** A row's group with another grouping than status: its id and label. */
	#bucketOf(item: ItemSummary): [string, string] {
		switch (this.groupBy) {
			case "priority":
				return [`priority:${item.priority}`, PRIORITY_MARKS[item.priority].label];
			case "agent": {
				const name = this.names.agent?.(item) ?? null;
				return name ? [`agent:${name}`, name] : ["agent:", "No agent"];
			}
			default:
				return item.assigneeUserId ? [`person:${item.assigneeUserId}`, this.names.person?.(item.assigneeUserId) ?? item.assigneeUserId] : ["person:", "No one"];
		}
	}

	/** The keys of the rows on screen, in order (folded groups left out): J/K, ranges and ⌘A follow it. */
	readonly order = $derived(this.groups.flatMap((group) => (group.collapsed ? [] : group.items.map((item) => item.key))));

	readonly selected = $derived(this.items.filter((item) => this.selection.has(item.key)));
	readonly openItem = $derived(this.open ? (this.items.find((item) => item.key === this.open) ?? null) : null);
	readonly empty = $derived(this.loaded && !this.error && this.items.length === 0);
	readonly filtered = $derived(!!this.typed.trim() || !!this.view.q);

	byKey(key: string): ItemSummary | null {
		return this.items.find((item) => item.key === key) ?? null;
	}

	// ── Reading ─────────────────────────────────────────────────────────────

	get #query(): ItemQuery {
		const q = queryOf(this.view, this.typed);
		return { ...(q ? { q } : {}), group: "status", sort: "updated", dir: "desc", limit: PAGE };
	}

	async load(): Promise<void> {
		const { org, project } = this.scope();
		if (!org) return;
		this.#restoreCollapsed(project ?? "all");
		const request = ++this.#request;
		this.#refresh++;
		const query = this.#query;
		const key = `items:${org}:${project ?? "all"}:${query.q ?? ""}`;
		// What this view showed last time, until the answer is there: coming back never starts from a blank list.
		const last = recall<ItemList>(key);
		if (last && this.#shown !== key) {
			this.#take(last, false);
			this.loaded = true;
		}
		this.#shown = key;
		this.loading = true;
		try {
			const list = remember(key, await this.deps.list({ org, project }, query));
			if (request !== this.#request) return;
			this.#take(list, false);
			this.error = null;
		} catch (err) {
			if (request === this.#request) this.error = message(err);
		} finally {
			if (request === this.#request) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	/** The view whose rows are on screen (its recall key). */
	#shown = "";

	/**
	 * Reads the rows again where they stand: each is brought up to date in its place. What would move, come or go is
	 * counted (`held`) for `arrange`, but for the items in `own` (the person's own act), which go where they belong.
	 */
	async refresh(own: readonly string[] = []): Promise<void> {
		const { org, project } = this.scope();
		if (!org) return;
		if (!this.loaded || this.loading) return this.load();
		const [request, refresh] = [this.#request, ++this.#refresh];
		let list: ItemList;
		try {
			list = await this.deps.list({ org, project }, { ...this.#query, limit: Math.min(MAX_READ, Math.max(PAGE, this.items.length)) });
		} catch {
			return; // The rows on screen stand; the next event reads again.
		}
		if (request !== this.#request || refresh !== this.#refresh) return;
		const fresh = new Map(list.items.map((item) => [item.id, item]));
		const had = new Set(this.items.map((item) => item.id));
		const mine = new Set(own);
		const now = (id: string) => !this.holds || mine.has(id);
		// A row that is not in a cut answer may only be further down it.
		const gone = this.items.filter((item) => !fresh.has(item.id) && !list.nextCursor);
		const isNew = list.items.filter((item) => !had.has(item.id) && (!this.nextCursor || now(item.id)));
		const places = new Map<string, ItemStatus>();
		for (const item of this.items) {
			const next = fresh.get(item.id);
			const place = this.#placeOf(item);
			if (next && next.status !== place && !now(item.id)) places.set(item.id, place);
		}
		const goes = new Set(gone.filter((item) => now(item.id)).map((item) => item.id));
		const comes = isNew.filter((item) => now(item.id));
		this.items = [...comes, ...this.items.filter((item) => !goes.has(item.id)).map((item) => fresh.get(item.id) ?? item)];
		this.#places = places;
		this.left = new Set(gone.filter((item) => !goes.has(item.id)).map((item) => item.id));
		this.held = places.size + this.left.size + (isNew.length - comes.length);
		this.#newest = list;
		// The counts are of what is shown: they follow when nothing is held back.
		if (!this.held) this.#count(list);
		else if (comes.length || goes.size || mine.size) this.#recount(list);
	}

	#count(list: ItemList): void {
		this.counts = Object.fromEntries(list.groups.map((g) => [g.id, g.count]));
		this.total = list.total;
	}

	/** The counts while some rows are held where they were: the answer's, with those rows still in their old groups. */
	#recount(list: ItemList): void {
		const counts: Partial<Record<ItemStatus, number>> = Object.fromEntries(list.groups.map((g) => [g.id, g.count]));
		for (const item of this.items) {
			const place = this.#places.get(item.id);
			if (place) {
				counts[item.status] = Math.max(0, (counts[item.status] ?? 0) - 1);
				counts[place] = (counts[place] ?? 0) + 1;
			} else if (this.left.has(item.id)) counts[item.status] = (counts[item.status] ?? 0) + 1;
		}
		this.counts = counts;
		this.total = list.total + this.left.size;
	}

	/** "Updated order": the rows go where they belong now, from what was read last (no wait). */
	arrange(): void {
		const list = this.#newest;
		if (list) this.#take(list, false);
	}

	/** The next page, after the last row. */
	async more(): Promise<void> {
		const { org, project } = this.scope();
		if (!org || !this.nextCursor || this.loading) return;
		const request = ++this.#request;
		this.loading = true;
		try {
			const list = await this.deps.list({ org, project }, { ...this.#query, cursor: this.nextCursor });
			if (request === this.#request) this.#take(list, true);
		} catch (err) {
			if (request === this.#request) this.error = message(err);
		} finally {
			if (request === this.#request) this.loading = false;
		}
	}

	#take(list: ItemList, append: boolean): void {
		const items = append ? [...this.items, ...list.items.filter((row) => !this.items.some((have) => have.id === row.id))] : list.items;
		this.items = items;
		this.#count(list);
		if (!append) {
			this.#places = new Map();
			this.left = new Set();
			this.held = 0;
			this.#newest = null;
		}
		this.nextCursor = list.nextCursor;
		this.invalid = list.invalid;
		this.selection.prune(items.map((item) => item.key));
		if (this.focused && !items.some((item) => item.key === this.focused)) this.focused = null;
	}

	setTyped(text: string): void {
		this.typed = text;
	}

	setView(view: ItemsView): void {
		if (view.id === this.view.id && view.q === this.view.q) return;
		this.view = view;
	}

	/** Brings the rows up to date on the project's item events while the page shows. Returns what stops it. */
	follow(): () => void {
		const project = this.scope().project;
		if (!project || !this.deps.follow) return () => {};
		let timer: ReturnType<typeof setTimeout> | null = null;
		const off = this.deps.follow(project, () => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => void this.refresh(), 250);
		});
		return () => {
			if (timer) clearTimeout(timer);
			off();
		};
	}

	/** Puts a row in its place after the person's own act (a move, a rename, a new item): its group's count follows. */
	put(row: ItemSummary): void {
		const had = this.items.find((item) => item.id === row.id);
		const from = had ? this.#placeOf(had) : null;
		if (from !== row.status) {
			const counts = { ...this.counts, [row.status]: (this.counts[row.status] ?? 0) + 1 };
			if (from) counts[from] = Math.max(0, (counts[from] ?? 1) - 1);
			else this.total += 1;
			this.counts = counts;
		}
		if (this.#places.has(row.id)) {
			this.#places = new Map([...this.#places].filter(([id]) => id !== row.id));
			this.held = Math.max(0, this.held - 1);
		}
		this.items = this.items.some((item) => item.id === row.id) ? this.items.map((item) => (item.id === row.id ? { ...item, ...row } : item)) : [row, ...this.items];
	}

	// ── Groups ──────────────────────────────────────────────────────────────

	#restoreCollapsed(scope: string): void {
		if (scope === this.#scopeKey) return;
		this.#scopeKey = scope;
		try {
			const raw = this.deps.storage?.getItem(COLLAPSE_KEY + scope);
			const ids = raw ? (JSON.parse(raw) as unknown[]) : [];
			this.collapsed = new Set(ids.filter((id): id is string => typeof id === "string"));
			const by = this.deps.storage?.getItem(GROUP_BY_KEY + scope);
			this.groupBy = GROUP_BY.some((g) => g.id === by) ? (by as ItemsGroupBy) : "status";
		} catch {
			this.collapsed = new Set();
		}
	}

	/** Groups the rows another way (the head's Group by), kept for the scope. */
	setGroupBy(by: ItemsGroupBy): void {
		this.groupBy = by;
		if (by !== "status") this.adding = null;
		try {
			this.deps.storage?.setItem(GROUP_BY_KEY + (this.scope().project ?? "all"), by);
		} catch {
			// Storage full or off: the grouping holds for this page.
		}
	}

	toggleGroup(id: string): void {
		const next = new Set(this.collapsed);
		if (!next.delete(id)) next.add(id);
		this.collapsed = next;
		try {
			this.deps.storage?.setItem(COLLAPSE_KEY + (this.scope().project ?? "all"), JSON.stringify([...next]));
		} catch {
			// Storage full or off: the fold holds for this page.
		}
	}

	// ── The keyboard ────────────────────────────────────────────────────────

	/** J/K: the next or previous row. */
	step(by: 1 | -1): string | null {
		const order = this.order;
		if (!order.length) return null;
		const at = this.focused ? order.indexOf(this.focused) : -1;
		const next = order[Math.max(0, Math.min(order.length - 1, at < 0 ? (by > 0 ? 0 : order.length - 1) : at + by))]!;
		this.focused = next;
		if (this.open) this.open = next;
		return next;
	}

	/** Opens a row in the split detail (null closes it). */
	show(key: string | null): void {
		this.open = key;
		if (key) this.focused = key;
	}

	/**
	 * The list's keys, from its `keydown`. `page` opens an item's page (⇧↵); `create` the quick add (C); `filter`
	 * focuses the filter (/). True when the key was the list's.
	 */
	keydown(event: Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey">, act: { page?: (key: string) => void; create?: () => void; filter?: () => void } = {}): boolean {
		if (event.altKey) return false;
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key;
		if (!mod && (key === "j" || key === "ArrowDown")) return !!this.step(1);
		if (!mod && (key === "k" || key === "ArrowUp")) return !!this.step(-1);
		if (key === "Enter" && this.focused) {
			if (event.shiftKey || mod) act.page?.(this.focused);
			else this.show(this.focused);
			return true;
		}
		if (!mod && (key === "x" || key === " ") && this.focused) {
			if (event.shiftKey) this.selection.range(this.focused, this.order);
			else this.selection.toggle(this.focused);
			return true;
		}
		if (!mod && key === "c" && act.create) {
			act.create();
			return true;
		}
		if (!mod && key === "/" && act.filter) {
			act.filter();
			return true;
		}
		if (key === "Escape") {
			if (this.open) {
				this.open = null;
				return true;
			}
			if (this.selection.any) {
				this.selection.clear();
				return true;
			}
			return false;
		}
		return this.selection.keydown(event, this.order);
	}

	/** A click on a row: ⌘ adds it, ⇧ a range, a plain click opens the split detail. */
	press(key: string, how: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }): void {
		if (how.shiftKey || how.metaKey || how.ctrlKey) {
			this.selection.pick(key, this.order, how);
			this.focused = key;
			return;
		}
		this.show(key);
	}

	// ── Moves ───────────────────────────────────────────────────────────────

	/**
	 * Moves rows by hand to `stored` (null: derived again). The rows move at once; Undo puts each one's earlier
	 * override back. A failure puts the row back and says why.
	 */
	async move(keys: readonly string[], stored: ItemStoredStatus | null, label?: string): Promise<number> {
		const rows = keys.map((key) => this.byKey(key)).filter((row): row is ItemSummary => !!row);
		if (!rows.length) return 0;
		const before = rows.map((row) => ({ row, stored: row.statusOverride as ItemStoredStatus | null }));
		const apply = async (targets: { row: ItemSummary; stored: ItemStoredStatus | null }[]) => {
			let done = 0;
			for (const { row, stored: to } of targets) {
				this.put({ ...row, status: statusAfterMove(to, row.status), statusOverride: to === "done" || to === "dropped" || to === "planned" ? to : null });
				try {
					this.put(await this.deps.move(row.id, to));
					done++;
				} catch (err) {
					this.put(row);
					this.deps.toast?.(`Could not move ${row.key}: ${message(err)}`, "error");
				}
			}
			return done;
		};
		const moved = await apply(rows.map((row) => ({ row, stored })));
		if (moved) {
			const to = statusAfterMove(stored, rows[0]!.status);
			this.deps.undo?.push(
				{
					label: label ?? (rows.length === 1 ? `${movedLabel(rows[0]!.key, to)} · by hand, no agent starts` : `Moved ${moved} items to ${STATUS_MARKS[to].label}`),
					undo: () => apply(before),
					redo: () => apply(rows.map((row) => ({ row, stored }))),
				},
				{ toast: true },
			);
		}
		return moved;
	}

	/** Puts rows in the trash; Undo takes them out again. */
	async remove(keys: readonly string[]): Promise<number> {
		const rows = keys.map((key) => this.byKey(key)).filter((row): row is ItemSummary => !!row);
		const gone: ItemSummary[] = [];
		for (const row of rows) {
			try {
				await this.deps.remove(row.id);
				gone.push(row);
			} catch (err) {
				this.deps.toast?.(`Could not delete ${row.key}: ${message(err)}`, "error");
			}
		}
		if (!gone.length) return 0;
		const ids = new Set(gone.map((row) => row.id));
		const counts = { ...this.counts };
		for (const row of gone) counts[this.#placeOf(row)] = Math.max(0, (counts[this.#placeOf(row)] ?? 1) - 1);
		this.counts = counts;
		this.total = Math.max(0, this.total - gone.length);
		this.items = this.items.filter((item) => !ids.has(item.id));
		this.selection.prune(this.items.map((item) => item.key));
		if (this.open && gone.some((row) => row.key === this.open)) this.open = null;
		this.deps.undo?.push(
			{
				label: gone.length === 1 ? `Deleted ${gone[0]!.key}` : `Deleted ${gone.length} items`,
				undo: async () => {
					for (const row of gone) this.put(await this.deps.restore(row.id));
				},
			},
			{ toast: true },
		);
		return gone.length;
	}

	/** Makes an item in the project (the quick add, C). Null when there is no project to make it in. */
	async create(title: string, status: ItemStatus | null = this.adding): Promise<ItemSummary | null> {
		const project = this.scope().project;
		const text = title.trim();
		if (!project || !text) return null;
		try {
			const made = await this.deps.create(project, { title: text });
			this.put(made);
			if (status && status !== made.status && status !== "planned") await this.move([made.key], COLUMN_MOVES[status]);
			this.adding = null;
			this.focused = made.key;
			return made;
		} catch (err) {
			this.deps.toast?.(`Could not make the item: ${message(err)}`, "error");
			return null;
		}
	}

	// ── The bulk bar ────────────────────────────────────────────────────────

	readonly bulkSpecs: readonly BulkSpec<ItemSummary>[] = [
		{ id: "done", label: "Mark done", icon: "circle-check", applies: (row) => row.status !== "done" },
		{ id: "planned", label: "Move to Planned", icon: "circle-dashed", applies: (row) => row.status !== "planned" },
		{ id: "queued", label: "Queue", icon: "clock", applies: (row) => row.status === "planned" },
		{ id: "derived", label: "Back to automatic", icon: "rotate-ccw", applies: (row) => row.statusOverride !== null },
		{ id: "delete", label: "Delete", icon: "trash-2", danger: true },
	];

	readonly bulk = $derived(bulkActions(this.bulkSpecs, this.selected));

	async runBulk(id: string): Promise<void> {
		const keys = this.selected.filter((row) => this.bulkSpecs.find((spec) => spec.id === id)?.applies?.(row) ?? true).map((row) => row.key);
		if (!keys.length || this.running) return;
		this.running = id;
		try {
			if (id === "delete") await this.remove(keys);
			else await this.move(keys, id === "derived" ? null : (id as ItemStoredStatus));
			this.selection.clear();
		} finally {
			this.running = null;
		}
	}
}
