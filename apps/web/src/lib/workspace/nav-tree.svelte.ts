/**
 * What the workspace's sidebar tree has folded: its Boards section (folded like VS Code's), the boards unfolded to
 * their groups, and the groups under a board (Docs, Prototypes, Projects, Research) folded to their header. Going to
 * a board, or to a project of a board, unfolds the way to it; nothing the person folded opens again until they go
 * somewhere inside it. Remembered in this browser, per workspace. The layout owns one, for the sidebar and a narrow
 * window's drawer.
 */
import type { NavBoardDoc, NavBoardGroup } from "@yard/shared/ui";

export type NavSection = "boards";
export type NavGroup = NavBoardGroup["id"];

const KEY = "yard:nav-tree";

interface Stored {
	folded?: Partial<Record<NavSection, boolean>>;
	boards?: string[];
	/** Folded groups, as `<board>:<group>`. */
	groups?: string[];
}

function read(key: string): Stored {
	try {
		const raw = localStorage.getItem(key);
		const parsed = raw ? (JSON.parse(raw) as unknown) : null;
		return parsed && typeof parsed === "object" ? (parsed as Stored) : {};
	} catch {
		return {};
	}
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

/** What a board seen open lists, for when it is unfolded away from it: its docs and its prototypes. */
export interface KnownBoard {
	docs: NavBoardDoc[];
	prototypes: NavBoardDoc[];
}

export class NavTree {
	/** Folded sections: their rows are hidden, their header stays with a short summary. */
	sections = $state<Record<NavSection, boolean>>({ boards: false });
	/** Boards unfolded to their groups. */
	boards = $state.raw<ReadonlySet<string>>(new Set());
	/** Groups folded to their header, as `<board>:<group>`. */
	groups = $state.raw<ReadonlySet<string>>(new Set());

	/** What each board seen open in this page's life lists: a board unfolded later shows it without being opened. Not remembered. */
	known = $state.raw<Readonly<Record<string, KnownBoard>>>({});

	#key: string;
	/** What `follow` and `reveal` last saw on screen: they unfold only when that changes. */
	#board: string | null = null;
	#project: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		const stored = read(this.#key);
		this.sections = { boards: stored.folded?.boards === true };
		this.boards = new Set(strings(stored.boards));
		this.groups = new Set(strings(stored.groups));
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ folded: this.sections, boards: [...this.boards], groups: [...this.groups] } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
	}

	folded(section: NavSection): boolean {
		return this.sections[section];
	}

	fold(section: NavSection, folded = !this.sections[section]): void {
		this.sections = { ...this.sections, [section]: folded };
		this.#save();
	}

	expanded(board: string): boolean {
		return this.boards.has(board);
	}

	/** Unfolds a board to its groups, or folds it; without `open`, the other way from now. */
	toggleBoard(board: string, open = !this.boards.has(board)): void {
		if (open === this.boards.has(board)) return;
		const next = new Set(this.boards);
		if (open) next.add(board);
		else next.delete(board);
		this.boards = next;
		this.#save();
	}

	groupFolded(board: string, group: NavGroup): boolean {
		return this.groups.has(`${board}:${group}`);
	}

	/** Folds a group of a board to its header, or unfolds it; without `folded`, the other way from now. */
	foldGroup(board: string, group: NavGroup, folded = !this.groupFolded(board, group)): void {
		if (folded === this.groupFolded(board, group)) return;
		const next = new Set(this.groups);
		if (folded) next.add(`${board}:${group}`);
		else next.delete(`${board}:${group}`);
		this.groups = next;
		this.#save();
	}

	/** What a board on screen lists, for when it is unfolded away from it. */
	remember(board: string, docs: NavBoardDoc[], prototypes: NavBoardDoc[]): void {
		const before = this.known[board];
		const same = (a: NavBoardDoc[] | undefined, b: NavBoardDoc[]) => !!a && a.length === b.length && a.every((doc, i) => doc.id === b[i]!.id && doc.title === b[i]!.title && doc.archived === b[i]!.archived && doc.untitled === b[i]!.untitled && doc.chats === b[i]!.chats);
		if (same(before?.docs, docs) && same(before?.prototypes, prototypes)) return;
		this.known = { ...this.known, [board]: { docs, prototypes } };
	}

	/**
	 * The board on screen (its id, on any of its pages). Going to one unfolds its section and its row, once: folding it
	 * again holds until the person goes to another. The open project's board is unfolded by `reveal` instead, from the
	 * sidebar, which knows which board that is.
	 */
	follow(board: string | null, _project?: string | null): void {
		let changed = false;
		if (board && board !== this.#board) changed = this.#unfold(board);
		this.#board = board;
		if (changed) this.#save();
	}

	/** The open project (its slug) is under `board`: going to it unfolds the board and its Projects, once. */
	reveal(project: string | null, board: string | null): void {
		if (project === this.#project) return;
		this.#project = project;
		if (!project || !board) return;
		let changed = this.#unfold(board);
		if (this.groupFolded(board, "projects")) {
			const next = new Set(this.groups);
			next.delete(`${board}:projects`);
			this.groups = next;
			changed = true;
		}
		if (changed) this.#save();
	}

	#unfold(board: string): boolean {
		let changed = false;
		if (this.sections.boards) (this.sections = { ...this.sections, boards: false }), (changed = true);
		if (!this.boards.has(board)) (this.boards = new Set([...this.boards, board])), (changed = true);
		return changed;
	}
}
