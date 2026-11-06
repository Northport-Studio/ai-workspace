/**
 * What the workspace's sidebar tree has folded: the folders of Resources (Recent, Docs, Prototypes, Sheets, Repos,
 * Research) and the sections under a canvas's outline, each folded to its header or not. Going to an item unfolds the section it is in, once; nothing the person folded opens again
 * until they go to another item of it. Remembered in this browser, per workspace (an older tree's board folds are
 * ignored). The layout owns one, for the sidebar and a narrow window's drawer.
 */
import type { NavKindSection } from "@yard/shared/ui";
// Straight from its file: the UI index brings components the unit tests cannot load.
import { movePane, NAV_PANE_IDS, paneOrderOf, type NavPaneId } from "@yard/shared/ui/app/sidebar-panes.ts";

export type NavGroup = NavKindSection["id"];

/** The folds of Resources' folders; the key before them (`yard:sidebar-tree`) held the folds of the old kind sections. */
const KEY = "yard:sidebar-folders";
const KINDS: readonly NavGroup[] = ["goals", "docs", "prototypes", "research", "canvases", "repos", "monitors", "apps", "insights", "outline", "unread", "files", "sources", "states", "chats", "library"];
/** Folded until the person unfolds them: every folder of Resources, and the Library's rows under a canvas's outline. */
const FOLDED_FIRST: readonly NavGroup[] = ["docs", "prototypes", "canvases", "repos", "research", "library"];
const HIDDEN_KEY = "yard:sidebar-hidden";
const ORDER_KEY = "yard:sidebar-order";

/** What a person can hide and order: the folders of Resources. */
export const HIDEABLE = ["docs", "prototypes", "canvases", "repos", "research"] as const;

const PANES_KEY = "yard:sidebar-panes";
export type PaneId = NavPaneId;
export const PANE_IDS: readonly PaneId[] = NAV_PANE_IDS;
/** A folder of Resources: one kind. */
export type ResourceFolder = NavItemId;

/** The panes in this browser, per workspace: which are folded, the share of each open pane, the quiet line, their order. */
export interface PaneState {
	folded: PaneId[];
	sizes: Partial<Record<PaneId, number>>;
	quietOpen: boolean;
	/** Every pane once, top to bottom: the person's order, then any pane they never placed in the default order. */
	order: PaneId[];
}

/** Reads what was stored, keeping only what still makes sense. */
export function paneStateOf(raw: unknown): PaneState {
	const stored = raw && typeof raw === "object" ? (raw as Partial<PaneState>) : {};
	const folded = Array.isArray(stored.folded) ? stored.folded.filter((id): id is PaneId => PANE_IDS.includes(id as PaneId)) : [];
	const sizes: Partial<Record<PaneId, number>> = {};
	for (const id of PANE_IDS) {
		const size = stored.sizes?.[id];
		if (typeof size === "number" && Number.isFinite(size) && size > 0 && size <= 1) sizes[id] = size;
	}
	return { folded, sizes, quietOpen: stored.quietOpen === true, order: paneOrderOf(stored.order) };
}

/** What a person can put in another order. */
const ORDERABLE: readonly string[] = HIDEABLE;

export type NavItemId = (typeof HIDEABLE)[number];

interface Stored {
	/** Kinds folded to their header. */
	kinds?: string[];
}

function read(key: string): unknown {
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as unknown) : null;
	} catch {
		return null;
	}
}

export class NavTree {
	/** Kinds folded to their header. */
	kinds = $state.raw<ReadonlySet<NavGroup>>(new Set());

	/** Rows the person hid from the sidebar (their pages still open). Remembered in this browser, per workspace. */
	hidden = $state.raw<ReadonlySet<NavItemId>>(new Set());

	/** A folded section held open only while its own page is on screen; it folds again when the page changes. */
	peeked = $state<NavGroup | null>(null);

	/** The order the person gave their rows: ids, first to last. A row not listed keeps its default place after those. */
	order = $state.raw<readonly string[]>([]);

	/** Workspace, Projects and Resources: folds, sizes and Projects' quiet line. */
	panes = $state.raw<PaneState>(paneStateOf(null));

	#key: string;
	#panesKey: string;
	#hiddenKey: string;
	#orderKey: string;
	/** What `reveal` last saw on screen: it unfolds only when that changes. */
	#item: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		this.#panesKey = `${PANES_KEY}:${workspace}`;
		this.panes = paneStateOf(read(this.#panesKey));
		this.#hiddenKey = `${HIDDEN_KEY}:${workspace}`;
		this.#orderKey = `${ORDER_KEY}:${workspace}`;
		const order = read(this.#orderKey);
		if (Array.isArray(order)) this.order = order.filter((id): id is string => ORDERABLE.includes(id as string));
		const hidden = read(this.#hiddenKey);
		if (Array.isArray(hidden)) this.hidden = new Set(hidden.filter((id): id is NavItemId => HIDEABLE.includes(id as NavItemId)));
		const stored = read(this.#key);
		const kinds = stored && typeof stored === "object" ? (stored as Stored).kinds : undefined;
		// Before the folders, Resources showed one kind by a chip: that kind's folder starts unfolded.
		const panes = read(this.#panesKey) as { chip?: unknown } | null;
		const chip = typeof panes?.chip === "string" ? panes.chip : null;
		const first = FOLDED_FIRST.filter((kind) => kind !== chip);
		this.kinds = new Set((Array.isArray(kinds) ? kinds : first).filter((kind): kind is NavGroup => KINDS.includes(kind as NavGroup)));
		// Recent was a folder of Resources: folded there, its pane starts folded. The folder's fold is dropped once read.
		if (Array.isArray(kinds) && kinds.includes("recent")) {
			if (!this.paneFolded("recent")) this.#setPanes({ ...this.panes, folded: [...this.panes.folded, "recent"] });
			this.#save();
		}
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ kinds: [...this.kinds] } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
	}

	#setPanes(next: PaneState): void {
		this.panes = next;
		try {
			localStorage.setItem(this.#panesKey, JSON.stringify(next));
		} catch {
			// Kept for this page's life only.
		}
	}

	paneFolded(id: PaneId): boolean {
		return this.panes.folded.includes(id);
	}

	/** Folds a pane to its header, or unfolds it. */
	foldPane(id: PaneId, folded = !this.paneFolded(id)): void {
		if (folded === this.paneFolded(id)) return;
		this.#setPanes({ ...this.panes, folded: folded ? [...this.panes.folded, id] : this.panes.folded.filter((other) => other !== id) });
	}

	/** The shares of the open panes after their edge was dragged; null gives the defaults back. */
	sizePanes(sizes: Partial<Record<PaneId, number>> | null): void {
		this.#setPanes({ ...this.panes, sizes: sizes ? paneStateOf({ sizes }).sizes : {} });
	}

	/** Moves a pane before another (to the bottom when `before` is null). */
	movePane(id: PaneId, before: PaneId | null): void {
		const order = movePane(this.panes.order, id, before);
		if (order.every((other, at) => other === this.panes.order[at])) return;
		this.#setPanes({ ...this.panes, order });
	}

	/** Moves a pane one place up (`-1`) or down (`1`); says whether it moved. */
	nudgePane(id: PaneId, by: -1 | 1): boolean {
		const order = this.panes.order;
		const at = order.indexOf(id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= order.length) return false;
		this.movePane(id, by < 0 ? order[to]! : (order[to + 1] ?? null));
		return true;
	}

	/** The panes or Resources' folders are in an order of the person's. */
	get reordered(): boolean {
		return this.order.length > 0 || this.panes.order.some((id, at) => id !== PANE_IDS[at]);
	}

	/** The panes back in the default order. */
	resetPaneOrder(): void {
		this.#setPanes({ ...this.panes, order: [...PANE_IDS] });
	}

	toggleQuiet(): void {
		this.#setPanes({ ...this.panes, quietOpen: !this.panes.quietOpen });
	}

	/** Hidden by the person; a section that cannot be hidden (Work, once a section) never is. */
	isHidden(id: NavItemId | NavGroup): boolean {
		return (this.hidden as ReadonlySet<string>).has(id);
	}

	/** Hides a row from the sidebar, or shows it again. */
	setHidden(id: NavItemId, hidden: boolean): void {
		if (hidden === this.hidden.has(id)) return;
		const next = new Set(this.hidden);
		if (hidden) next.add(id);
		else next.delete(id);
		this.#setHidden(next);
	}

	/** Shows every row again. */
	showAll(): void {
		if (this.hidden.size) this.#setHidden(new Set());
	}

	#setHidden(next: ReadonlySet<NavItemId>): void {
		this.hidden = next;
		try {
			localStorage.setItem(this.#hiddenKey, JSON.stringify([...next]));
		} catch {
			// Kept for this page's life only.
		}
	}

	/** `rows` in the person's order; rows they never placed keep their given order after the placed ones. */
	sorted<T extends { id: string }>(rows: readonly T[]): T[] {
		const rank = (id: string) => {
			const at = this.order.indexOf(id);
			return at < 0 ? Number.MAX_SAFE_INTEGER : at;
		};
		return rows.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row.id) - rank(b.row.id) || a.index - b.index).map((entry) => entry.row);
	}

	/** Moves `id` one place up (`-1`) or down (`1`) among `ids`, the rows as listed now. */
	move(ids: readonly string[], id: string, by: -1 | 1): void {
		const from = ids.indexOf(id);
		const to = from + by;
		if (from < 0 || to < 0 || to >= ids.length) return;
		const next = [...ids];
		next.splice(to, 0, ...next.splice(from, 1));
		this.#setOrder(next);
	}

	/** Puts `id` before `before` among `ids`, the rows as listed now (after the last when `before` is null): a folder's header dropped. */
	place(ids: readonly string[], id: string, before: string | null): void {
		if (!ids.includes(id) || id === before) return;
		const next = ids.filter((other) => other !== id);
		const at = before ? next.indexOf(before) : -1;
		next.splice(at < 0 ? next.length : at, 0, id);
		this.#setOrder(next);
	}

	#setOrder(next: readonly string[]): void {
		this.order = [...next, ...this.order.filter((other) => !next.includes(other))].filter((id) => ORDERABLE.includes(id));
		try {
			localStorage.setItem(this.#orderKey, JSON.stringify(this.order));
		} catch {
			// Kept for this page's life only.
		}
	}

	/** Back to the default order. */
	resetOrder(): void {
		if (!this.order.length) return;
		this.order = [];
		try {
			localStorage.removeItem(this.#orderKey);
		} catch {
			// Kept for this page's life only.
		}
	}

	folded(kind: NavGroup): boolean {
		return this.kinds.has(kind) && this.peeked !== kind;
	}

	/** The section whose page is on screen (or null): shown open for as long as it is, unless it is unfolded anyway. */
	peek(kind: NavGroup | null): void {
		const next = kind && this.kinds.has(kind) && !this.isHidden(kind) ? kind : null;
		if (next !== this.peeked) this.peeked = next;
	}

	/** Folds a section to its header, or unfolds it; without `folded`, the other way from now. */
	fold(kind: NavGroup, folded = !this.folded(kind)): void {
		if (this.peeked === kind) this.peeked = null;
		if (folded === this.kinds.has(kind)) return;
		const next = new Set(this.kinds);
		if (folded) next.add(kind);
		else next.delete(kind);
		this.kinds = next;
		this.#save();
	}

	/** The item on screen (`id`, of `kind`): going to it unfolds its section, once; folding it again holds until another item. */
	reveal(kind: NavGroup | null, id: string | null): void {
		const key = kind && id ? `${kind}:${id}` : null;
		if (key === this.#item) return;
		this.#item = key;
		if (kind && !this.isHidden(kind) && this.folded(kind)) this.fold(kind, false);
	}
}
