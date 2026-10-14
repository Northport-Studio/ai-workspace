/**
 * What the workspace's sidebar tree has folded: its Boards and Work sections (folded like VS Code's), the boards
 * unfolded to their docs, and whether the Projects row is unfolded to the projects. Going to a board or a project
 * unfolds the way to it; nothing the person folded opens again until they go somewhere inside it. Remembered in
 * this browser, per workspace. The layout owns one, for the sidebar and a narrow window's drawer.
 */
import type { NavBoardDoc } from "@yard/shared/ui";

export type NavSection = "boards" | "work";

const KEY = "yard:nav-tree";

interface Stored {
	folded?: Partial<Record<NavSection, boolean>>;
	boards?: string[];
	projects?: boolean;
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

export class NavTree {
	/** Folded sections: their rows are hidden, their header stays with a short summary. */
	sections = $state<Record<NavSection, boolean>>({ boards: false, work: false });
	/** Boards unfolded to their docs. */
	boards = $state.raw<ReadonlySet<string>>(new Set());
	/** The Projects row is unfolded to the projects. */
	projects = $state(false);

	/** The docs of each board seen open in this page's life: a board unfolded later lists them without being opened. Not remembered. */
	known = $state.raw<Readonly<Record<string, NavBoardDoc[]>>>({});

	#key: string;
	/** What `follow` last saw on screen: it unfolds only when that changes. */
	#board: string | null = null;
	#project: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		const stored = read(this.#key);
		this.sections = { boards: stored.folded?.boards === true, work: stored.folded?.work === true };
		this.boards = new Set(Array.isArray(stored.boards) ? stored.boards.filter((id): id is string => typeof id === "string") : []);
		this.projects = stored.projects === true;
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ folded: this.sections, boards: [...this.boards], projects: this.projects } satisfies Stored));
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

	/** Unfolds a board to its docs, or folds it; without `open`, the other way from now. */
	toggleBoard(board: string, open = !this.boards.has(board)): void {
		if (open === this.boards.has(board)) return;
		const next = new Set(this.boards);
		if (open) next.add(board);
		else next.delete(board);
		this.boards = next;
		this.#save();
	}

	toggleProjects(open = !this.projects): void {
		if (open === this.projects) return;
		this.projects = open;
		this.#save();
	}

	/** The docs of a board on screen, for when it is unfolded away from it. */
	remember(board: string, docs: NavBoardDoc[]): void {
		const before = this.known[board];
		if (before && before.length === docs.length && before.every((doc, i) => doc.id === docs[i]!.id && doc.title === docs[i]!.title && doc.archived === docs[i]!.archived && doc.untitled === docs[i]!.untitled && doc.chats === docs[i]!.chats)) return;
		this.known = { ...this.known, [board]: docs };
	}

	/**
	 * What is on screen: the open board (its id, on any of its pages), the open project (its slug). Going to one
	 * unfolds its section and its row, once: folding it again holds until the person goes to another.
	 */
	follow(board: string | null, project: string | null): void {
		let changed = false;
		if (board && board !== this.#board) {
			if (this.sections.boards) (this.sections = { ...this.sections, boards: false }), (changed = true);
			if (!this.boards.has(board)) (this.boards = new Set([...this.boards, board])), (changed = true);
		}
		if (project && project !== this.#project) {
			if (this.sections.work) (this.sections = { ...this.sections, work: false }), (changed = true);
			if (!this.projects) (this.projects = true), (changed = true);
		}
		this.#board = board;
		this.#project = project;
		if (changed) this.#save();
	}
}
