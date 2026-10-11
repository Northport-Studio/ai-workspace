/**
 * What the chat's context line says about where the person is: "Context: pinned, and what you select" on a board,
 * "Context: this project" in a project. One small table, so a page that narrows the chat to one thing (an opened
 * stat, a prototype) adds its words here and sets `session.chatFocus = { kind }` while it is open.
 */
import type { WorkspacePlace } from "./places.ts";

export interface ChatPlaceInput {
	place: WorkspacePlace;
	/** The chat shown is a project's. */
	project: boolean;
	/** What the page narrowed the chat to (`session.chatFocus`), if anything. */
	focus?: { kind: string; title?: string } | null;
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
	pinned: "everything pinned, and the rows you select",
	project: "this project",
	files: "pinned",
	monitors: "pinned",
	start: "pinned",
	home: "pinned",
	projects: "pinned",
	insights: "the stats on this page",
	apps: "pinned",
	feedback: "pinned",
	other: "pinned",
};

/** The words after "Context: ". */
export function chatPlaceLabel(input: ChatPlaceInput): string {
	const focus = input.focus ? CHAT_FOCUS[input.focus.kind] : undefined;
	if (focus) return focus;
	if (input.project) return PLACE.project;
	return PLACE[input.place];
}
