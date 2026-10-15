/**
 * What the chat's context line says about where the person is: "Context: pinned, and what you select" on a board,
 * "Context: this project" in a project. One small table, so a page that narrows the chat to one thing (an opened
 * stat, a prototype) adds its words here and sets `session.chatFocus = { kind }` while it is open.
 */
import type { ContextDefaults } from "#lib/state/default-context.ts";
import type { WorkspacePlace } from "./places.ts";

export interface ChatPlaceInput {
	place: WorkspacePlace;
	/** The chat shown is a project's. */
	project: boolean;
	/** What the page narrowed the chat to (`session.chatFocus`), if anything. */
	focus?: { kind: string; title?: string } | null;
	/** What the account reads when nothing is selected (`contextDefaults`). Left out: the pinned blocks on a board, the whole project in one. */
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
	board: "pinned, and what you select",
	uploads: "what you tick",
	prototype: "this prototype",
	pinned: "everything pinned, and the rows you select",
	project: "this project",
	files: "pinned",
	monitors: "pinned",
	start: "pinned",
	home: "pinned",
	projects: "pinned",
	docs: "pinned",
	repos: "pinned",
	prototypes: "pinned",
	canvases: "pinned",
	investigate: "pinned",
	insights: "the stats on this page",
	apps: "pinned",
	feedback: "pinned",
	other: "pinned",
};

/** The places whose chat reads the pinned blocks until something is selected: with "The whole workspace" chosen, it reads that instead. */
const WHOLE: Partial<Record<WorkspacePlace, string>> = {
	board: "the whole workspace, until you select blocks",
	pinned: "the whole workspace, until you select rows",
	files: "the whole workspace",
	monitors: "the whole workspace",
	start: "the whole workspace",
	home: "the whole workspace",
	projects: "the whole workspace",
	docs: "the whole workspace",
	prototypes: "the whole workspace",
	canvases: "the whole workspace",
	investigate: "the whole workspace",
	apps: "the whole workspace",
	other: "the whole workspace",
};

/** A project's chat with "Only pinned blocks" chosen. */
const PROJECT_PINNED = "pinned and the spec, and what you select";

/** The words after "Context: ". */
export function chatPlaceLabel(input: ChatPlaceInput): string {
	const focus = input.focus ? CHAT_FOCUS[input.focus.kind] : undefined;
	if (focus) return focus;
	if (input.project) return input.defaults?.project === "pinned" ? PROJECT_PINNED : PLACE.project;
	return (input.defaults?.workspace === "workspace" ? WHOLE[input.place] : undefined) ?? PLACE[input.place];
}
