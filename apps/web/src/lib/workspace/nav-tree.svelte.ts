/**
 * What the workspace's sidebar tree has folded: its kind sections (Docs, Prototypes, Projects, Research), each folded
 * to its header or not. Going to an item unfolds the section it is in, once; nothing the person folded opens again
 * until they go to another item of it. Remembered in this browser, per workspace (an older tree's board folds are
 * ignored). The layout owns one, for the sidebar and a narrow window's drawer.
 *
 * It also keeps what each board seen open lists (`known`), so the sections can list the docs and prototypes of boards
 * that are not on screen: those are remembered per workspace too, as they were when last seen.
 */
import type { NavBoardDoc, NavKindSection } from "@yard/shared/ui";

export type NavGroup = NavKindSection["id"];

const KEY = "yard:nav-tree";
const KNOWN_KEY = "yard:nav-known";
const KINDS: readonly NavGroup[] = ["docs", "prototypes", "projects", "research", "canvases"];
const HIDDEN_KEY = "yard:nav-hidden";

/** The sidebar rows a person can hide: the lower places and the kind sections. */
export const HIDEABLE = ["monitors", "insights", "apps", "feedback", "docs", "prototypes", "projects", "research", "canvases"] as const;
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

/** What a board seen open lists, for when it is not on screen: its docs and its prototypes. */
export interface KnownBoard {
	docs: NavBoardDoc[];
	prototypes: NavBoardDoc[];
}

export class NavTree {
	/** Kinds folded to their header. */
	kinds = $state.raw<ReadonlySet<NavGroup>>(new Set());

	/** What each board seen open lists: a section shows it without the board being opened. */
	known = $state.raw<Readonly<Record<string, KnownBoard>>>({});

	/** Rows the person hid from the sidebar (their pages still open). Remembered in this browser, per workspace. */
	hidden = $state.raw<ReadonlySet<NavItemId>>(new Set());

	#key: string;
	#knownKey: string;
	#hiddenKey: string;
	/** What `reveal` last saw on screen: it unfolds only when that changes. */
	#item: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		this.#knownKey = `${KNOWN_KEY}:${workspace}`;
		this.#hiddenKey = `${HIDDEN_KEY}:${workspace}`;
		const hidden = read(this.#hiddenKey);
		if (Array.isArray(hidden)) this.hidden = new Set(hidden.filter((id): id is NavItemId => HIDEABLE.includes(id as NavItemId)));
		const stored = read(this.#key);
		const kinds = stored && typeof stored === "object" ? (stored as Stored).kinds : undefined;
		this.kinds = new Set((Array.isArray(kinds) ? kinds : []).filter((kind): kind is NavGroup => KINDS.includes(kind as NavGroup)));
		const known = read(this.#knownKey);
		if (known && typeof known === "object" && !Array.isArray(known)) this.known = known as Record<string, KnownBoard>;
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ kinds: [...this.kinds] } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
	}

	isHidden(id: NavItemId): boolean {
		return this.hidden.has(id);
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

	folded(kind: NavGroup): boolean {
		return this.kinds.has(kind);
	}

	/** Folds a section to its header, or unfolds it; without `folded`, the other way from now. */
	fold(kind: NavGroup, folded = !this.folded(kind)): void {
		if (folded === this.folded(kind)) return;
		const next = new Set(this.kinds);
		if (folded) next.add(kind);
		else next.delete(kind);
		this.kinds = next;
		this.#save();
	}

	/** What a board on screen lists, for when it is not on screen. */
	remember(board: string, docs: NavBoardDoc[], prototypes: NavBoardDoc[]): void {
		const before = this.known[board];
		const same = (a: NavBoardDoc[] | undefined, b: NavBoardDoc[]) => !!a && a.length === b.length && a.every((doc, i) => doc.id === b[i]!.id && doc.title === b[i]!.title && doc.archived === b[i]!.archived && doc.untitled === b[i]!.untitled && doc.chats === b[i]!.chats);
		if (same(before?.docs, docs) && same(before?.prototypes, prototypes)) return;
		this.known = { ...this.known, [board]: { docs, prototypes } };
		try {
			localStorage.setItem(this.#knownKey, JSON.stringify(this.known));
		} catch {
			// Kept for this page's life only.
		}
	}

	/** The item on screen (`id`, of `kind`): going to it unfolds its section, once; folding it again holds until another item. */
	reveal(kind: NavGroup | null, id: string | null): void {
		const key = kind && id ? `${kind}:${id}` : null;
		if (key === this.#item) return;
		this.#item = key;
		if (kind && !this.hidden.has(kind) && this.folded(kind)) this.fold(kind, false);
	}
}
