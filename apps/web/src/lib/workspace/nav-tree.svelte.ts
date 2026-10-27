/**
 * What the workspace's sidebar tree has folded: its kind sections (Docs, Prototypes, Investigate…; Work is a place, not folded), each folded
 * to its header or not. Going to an item unfolds the section it is in, once; nothing the person folded opens again
 * until they go to another item of it. Remembered in this browser, per workspace (an older tree's board folds are
 * ignored). The layout owns one, for the sidebar and a narrow window's drawer.
 */
import type { NavKindSection } from "@yard/shared/ui";
import { RAIL_PLACES } from "./rail.ts";

export type NavGroup = NavKindSection["id"];

const KEY = "yard:nav-tree";
const KINDS: readonly NavGroup[] = ["pinned", "goals", "docs", "prototypes", "research", "canvases", "repos", "needs_you", "recent", "working", "ready", "drafts", "monitors", "apps", "insights", "outline", "unread", "files", "sources", "states", "chats", "library"];
/** Folded until the person unfolds them: Work's drafts, and the Library's rows under a canvas's outline. */
const FOLDED_FIRST: readonly NavGroup[] = ["drafts", "library"];
const HIDDEN_KEY = "yard:nav-hidden";
const ORDER_KEY = "yard:nav-order";

/** What a person can hide: the rail's places other than Home, Work and Library, Home's Pinned and the Library's kinds. */
export const HIDEABLE = ["chats", "files", "live", "feedback", "pinned", "goals", "docs", "prototypes", "research", "canvases"] as const;

/** What a person can put in another order: the rail's places and the Library's kinds. */
const ORDERABLE: readonly string[] = [...RAIL_PLACES, ...HIDEABLE];

/** What an older sidebar stored as hidden, in today's ids: Monitors, Insights and Apps all hidden is Live hidden. */
export function migrateHidden(stored: readonly unknown[]): NavItemId[] {
	const ids = stored.filter((id): id is string => typeof id === "string");
	const live = ["monitors", "insights", "apps"].every((id) => ids.includes(id));
	return [...new Set([...ids, ...(live ? ["live"] : [])])].filter((id): id is NavItemId => HIDEABLE.includes(id as NavItemId));
}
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

	#key: string;
	#hiddenKey: string;
	#orderKey: string;
	/** What `reveal` last saw on screen: it unfolds only when that changes. */
	#item: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		this.#hiddenKey = `${HIDDEN_KEY}:${workspace}`;
		this.#orderKey = `${ORDER_KEY}:${workspace}`;
		const order = read(this.#orderKey);
		if (Array.isArray(order)) this.order = order.filter((id): id is string => ORDERABLE.includes(id as string));
		const hidden = read(this.#hiddenKey);
		if (Array.isArray(hidden)) this.hidden = new Set(migrateHidden(hidden));
		const stored = read(this.#key);
		const kinds = stored && typeof stored === "object" ? (stored as Stored).kinds : undefined;
		this.kinds = new Set((Array.isArray(kinds) ? kinds : FOLDED_FIRST).filter((kind): kind is NavGroup => KINDS.includes(kind as NavGroup)));
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ kinds: [...this.kinds] } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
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
		this.order = [...next, ...this.order.filter((other) => !next.includes(other))];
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
