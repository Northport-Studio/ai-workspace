import type { Snippet } from "svelte";
import type { StatusTone } from "@yard/shared/ui";
import type { PaneStack } from "./pane.svelte.ts";
import type { ChatPageRoom } from "#lib/chat/chat-room.ts";
import type { AgentChoice } from "#lib/chat/chat-model.ts";
import type { MachineChoice } from "./machine-choice.svelte.ts";

/**
 * What a page that has its chat as part of it (`PageWithChat`: a spec, a project, an investigation's tab, Insights)
 * says about that chat. While one is set, the chat is a fixed column at the right of the page from 1150px (it cannot
 * be minimised there) and a sheet below that; an investigation's tab is a canvas, and has it as the canvas's floating box.
 */
export interface ChatPin {
	/** Where what is asked goes on a page with no chat of its own yet; left out, it starts a project. */
	ask?: (text: string, choice?: AgentChoice) => Promise<unknown>;
	/** The head's words instead of "Workspace agent": the investigation's question, "Ask about Insights". */
	title?: string;
	/** How the room reads instead of "New project · <workspace>", on a page whose questions start projects of its own agent: Studio. */
	room?: ChatPageRoom;
	/** A word beside the title: "Investigation", "This canvas". */
	mark?: string;
	placeholder?: string;
	/** The composer's button: "Ask". */
	sendLabel?: string;
	/** The page has one chat and no others: the strip of chat tabs is not shown. */
	single?: boolean;
	/** The state of what the chat is about, at the right of its head: a project's "Working". */
	status?: { label: string; tone: StatusTone };
	/** Chips of the page's own, before the chat's context chips: "Stats: Every canvas". */
	chips?: { id: string; label: string }[];
	onremovechip?: (id: string) => void;
	/** "Edit context" under the chips: the picker. */
	oneditcontext?: () => void;
	/** A second tab beside "Chat": "Context N", with what it lists. */
	context?: { count: number; body: Snippet };
	/** A project's own chat: a column at the right of the page that is always there, with this head instead of its own band. */
	project?: boolean;
	/** The page draws its chat itself (a project: a column at its left, under its header); the frame draws nothing for it. */
	inline?: boolean;
	head?: Snippet;
	/** It takes the whole row: the work is put away, or a phone is on Chat. */
	fill?: boolean;
	/** What is clicked in the chat opens over the chat: a project's. */
	pane?: PaneStack;
	/** The big chat of a wide window: its column is centred, wide enough to read. */
	big?: boolean;
	/** "Runs on" beside who works (the workspace chat): the machine the projects it proposes run on. */
	machine?: MachineChoice;
}
