import type { Block } from "@yard/shared/canvas";
import type { components } from "@yard/shared/client";
import type { CanvasPerson } from "#lib/canvas/host.ts";
import type { ProjectSource } from "#lib/canvas/repo-refs.ts";

export type WorkspaceDto = components["schemas"]["Workspace"];
export type WorkspacePatch = components["schemas"]["UpdateWorkspaceBody"];
export type ContainerDto = components["schemas"]["Container"];

/** Someone with this workspace open, as presence reports them. */
export interface PresentPerson extends CanvasPerson {
	/** "canvas", "files", "git" or a container slug. */
	view: string;
}

export interface SessionUser {
	id: string;
	name: string;
	email: string;
}

/** What the canvas page lends the session so the frame can act on the canvas. */
export interface CanvasBinding {
	select(ids: string[]): void;
	titleOf(block: Block): string;
	/** The block with this id on that canvas, if it has one. */
	block(id: string): Block | undefined;
	/** Every block on that canvas. */
	blocks(): Block[];
	/** Adds an empty note in the middle of the view, selected. */
	addNote(): void;
	/** "Add", then "Stat": the form, for the tab that canvas shows. */
	addStat?(at?: { x: number; y: number }): void;
	/** "Prototype" on a selection of that canvas: the form, with those blocks as what it is made from. */
	startPrototype?(blockIds: string[]): void;
	/** "Add", then "Prototype": the form. */
	addPrototype?(at?: { x: number; y: number }): void;
}

/** The tab on screen, for the sidebar's "On this tab": its blocks, and how to select and show one. */
export interface OpenTab {
	blocks(): readonly Block[];
	titleOf(block: Block): string;
	selected(): ReadonlySet<string>;
	select(ids: string[]): void;
	/** Selects the block and brings it into view (on the canvas, or in the list). */
	show(id: string): void;
	/** "Run all stats again" in the tab's menu: every approved stat of the tab, now. */
	runStats?(): void;
	/** A state word for a block ("Working", "Approve"), for its row in the sidebar's outline. */
	stateOf?(block: Block): { label: string; tone: "ok" | "warn" | "danger" | "info" | "neutral" } | undefined;
}

/** How a new project starts: a spec first, or straight to work. */
export type ContainerFlow = components["schemas"]["Container"]["flow"];

/** What the "Create spec" dialog starts from. */
/** What a project is started from (`createSpec`, `writeSpec`, `projectFrom`, `proposeSpec`): filled into Home's composer. */
export interface SpecRequest {
	/** The blocks that become the new project's context, by their id on the workspace canvas. `local`: made in the project `from` and not on the workspace canvas yet (`children`: the blocks inside it, when it is a group). */
	blocks: { id: string; label: string; local?: boolean; children?: string[]; /** The repository a repo or code block stands for: the project checks it out. */ repoId?: string }[];
	/** The project whose canvas the selection was made on; null for the workspace canvas. */
	from?: { id: string; slug: string; title: string } | null;
	/** "Start a new project…" on a finished project: the blocks are the ones `from` linked from the workspace. */
	linked?: boolean;
	/** Which flow the dialog opens with: a spec first, or (`direct`, "Work →") straight to work. */
	flow?: ContainerFlow;
	/** Filled in from an agent's spec action, or `/spec …` in the chat: the dialog starts with these instructions. */
	instructions?: string;
	/** Repository slugs to tick (as worktrees) once the mounted list is known. */
	repos?: string[];
	/** Files under the workspace home to attach (`uploads/…`). */
	attachments?: string[];
	/** Names the spec card mentioned that the project will not get (not on the canvas): the dialog warns about them. */
	unresolved?: string[];
	/** "New project from this" on a repo block's pull request or branch: the project's worktree of that repository starts there. */
	source?: ProjectSource;
	/** The sheet the blocks are on, when it is not the first. */
	sheetId?: string | null;
	/** The chat message and the index of the agent's spec action this was proposed by: its card says once it is created. */
	fromChat?: SpecSource;
	/**
	 * "Write spec" on a spec block of the board: the project is made from that block (its text is the spec, the
	 * blocks it is connected to are `blocks`). The dialog only confirms the repositories and the model.
	 */
	specBlock?: { id: string; title: string };
	/** "Only create the branch" on a repo block's branch or pull request: set up without instructions, no agent starts. */
	idle?: boolean;
}

/** Where in a chat a project was proposed: a message and the index of its spec action. */
export interface SpecSource {
	chatId: string;
	messageId: string;
	index: number;
}

/** A block of the workspace canvas and what it is called there (a note by its first line). */
export interface CanvasEntry {
	block: Block;
	title: string;
}
