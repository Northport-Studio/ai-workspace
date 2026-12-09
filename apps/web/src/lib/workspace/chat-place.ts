/**
 * What the chat's context line says about where the person is: "Context: what you select" on a board,
 * "Context: this project" in a project. One small table, so a page that narrows the chat to one thing (an opened
 * stat, a prototype) adds its words here and sets `session.chatFocus = { kind }` while it is open.
 */
import type { ChatPlace } from "@yard/shared/contract";
import type { ContextDefaults } from "#lib/format/default-context.ts";
import type { WorkspacePlace } from "./places.ts";

export interface ChatPlaceInput {
	place: WorkspacePlace;
	/** The chat shown is a project's. */
	project: boolean;
	/** What the page narrowed the chat to (`session.chatFocus`), if anything. */
	focus?: { kind: string; title?: string } | null;
	/** What the account reads when nothing is selected (`contextDefaults`). Left out: what is selected on a board, the whole project in one. */
	defaults?: ContextDefaults;
}

/** By `chatFocus.kind`. Add a line for each thing a chat can be about. */
export const CHAT_FOCUS: Record<string, string> = {
	stat: "this stat",
	prototype: "this prototype",
	spec: "this spec",
	monitor: "this monitor",
	investigation: "this tab, and what you select",
};

const PLACE: Record<WorkspacePlace, string> = {
	sheet: "what you select",
	prototype: "this prototype",
	project: "this project",
	files: "what you select",
	search: "what you select",
	inbox: "what you select",
	plan: "what you select",
	calendar: "the days you look at",
	monitors: "what you select",
	home: "what you select",
	actions: "this action, and what you select",
	projects: "what you select",
	repos: "what you select",
	prototypes: "what you select",
	canvases: "what you select",
	insights: "the stats on this page",
	apps: "what you select",
	feedback: "what you select",
	mods: "this mod, and what you select",
	computers: "the computer you select",
	running: "the log you look at",
	accounts: "what you select",

	history: "what you select",
	terminal: "what you select",
	conflicts: "what you select",
	other: "what you select",
};

/** The places whose chat reads only what is selected: with "The whole workspace" chosen, it reads that instead. */
const WHOLE: Partial<Record<WorkspacePlace, string>> = {
	sheet: "the whole workspace, until you select blocks",
	files: "the whole workspace",
	monitors: "the whole workspace",
	home: "the whole workspace",
	projects: "the whole workspace",
	prototypes: "the whole workspace",
	canvases: "the whole workspace",
	apps: "the whole workspace",
	other: "the whole workspace",
};

/** A project's chat with "Only the spec and what I select" chosen. */
const PROJECT_SELECTED = "the spec, and what you select";

/** The words after "Context: ". */
export function chatPlaceLabel(input: ChatPlaceInput): string {
	const focus = input.focus ? CHAT_FOCUS[input.focus.kind] : undefined;
	if (focus) return focus;
	if (input.project) return input.defaults?.project === "selected" ? PROJECT_SELECTED : PLACE.project;
	return (input.defaults?.workspace === "workspace" ? WHOLE[input.place] : undefined) ?? PLACE[input.place];
}

/** Where the person is, told to the agent with every message: the page, the item on it and, on a canvas, the tab. */
export function chatLocationOf(input: {
	place: WorkspacePlace;
	containerSlug?: string;
	projectTitle?: string;
	docId: string | null;
	block?: string;
	sheetId: string | null;
	sheet: { kind: string; name?: string | null } | null | undefined;
}): ChatPlace {
	const { place, containerSlug, projectTitle, docId, block, sheetId, sheet } = input;
	return place === "project" ? { page: "project", ...(containerSlug ? { id: containerSlug } : {}), ...(projectTitle ? { title: projectTitle } : {}) }
		: place === "prototype" ? { page: "prototype", ...(block ? { id: block } : {}) }
		: place === "sheet" && docId ? { page: "doc", id: docId, sheetId }
		: place === "sheet" && sheet?.kind === "investigation" ? { page: "investigation", id: sheetId ?? undefined, sheetId, ...(sheet.name ? { title: sheet.name } : {}) }
		: place === "sheet" ? { page: "canvas", sheetId, ...(sheet?.name ? { tab: sheet.name } : {}), ...(sheet?.kind === "canvas" && sheet.name ? { title: sheet.name } : {}) }
		: place === "prototypes" ? { page: "prototypes" }
		: place === "projects" ? { page: "projects" }
		: place === "monitors" ? { page: "monitors" }
		: place === "files" ? { page: "files" }
		: place === "home" ? { page: "workspace" }
		: { page: "other" };
}
