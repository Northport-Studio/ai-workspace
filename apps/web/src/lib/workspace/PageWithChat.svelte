<script lang="ts">
	/*
	 * A page with its chat as part of it: the page at the left and the chat as a fixed column at the right from 1150px
	 * (resized by its edge, not minimised), a sheet below that; an investigation's tab, a canvas, has it floating over the
	 * canvas like any canvas tab's. The chat is the one the page's place
	 * has (a project's agent, an investigation's own chat, the workspace's on Insights); the workspace frame draws it,
	 * this says how. Used by the spec page, the project page, an investigation's tab and Insights.
	 */
	import type { Snippet } from "svelte";
	import { onDestroy, untrack } from "svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ChatPin } from "./chat-pin.ts";
	import type { ChatPageRoom } from "#lib/chat/chat-room.ts";
	import type { AgentChoice } from "#lib/chat/chat-model.ts";

	interface Props {
		session: WorkspaceSession;
		/** The chat's head instead of the agent's name. */
		title?: string;
		/** How the room reads on a page whose questions start projects of its own agent (Studio). */
		room?: ChatPageRoom;
		/** A word beside it: "Investigation". */
		mark?: string;
		/** The state of what the chat is about, at the right of its head: a project's "Working". */
		status?: ChatPin["status"];
		placeholder?: string;
		/** The composer's button: "Ask". */
		sendLabel?: string;
		/** The page has one chat and no others: no strip of chat tabs. */
		single?: boolean;
		/** Chips of the page's own in the chat's context line, and what removing one does. */
		chips?: { id: string; label: string }[];
		onremovechip?: (id: string) => void;
		/** "Edit context" in the chat: the picker. */
		oneditcontext?: () => void;
		/** Where what is asked goes on a page with no chat of its own yet. */
		ask?: (text: string, choice?: AgentChoice) => Promise<unknown>;
		/** How many blocks the "Context N" tab lists; the tab shows when `context` is given. */
		contextCount?: number;
		context?: Snippet;
		/** A project's own chat: always there at the right of the page, with this head. */
		project?: boolean;
		/** The page draws the chat itself; the frame only knows what it says. */
		inline?: boolean;
		head?: Snippet;
		/** The chat takes the whole row. */
		fill?: boolean;
		big?: boolean;
		/** What is clicked in the chat opens over it. */
		pane?: ChatPin["pane"];
		/** "Runs on" in the chat's composer. */
		machine?: ChatPin["machine"];
		children: Snippet;
	}

	let { session, title, room, mark, status, placeholder, sendLabel, single = false, chips, onremovechip, oneditcontext, ask, contextCount = 0, context, project = false, inline = false, head, fill = false, big = false, pane, machine, children }: Props = $props();

	$effect(() => {
		const pin = { title, room, mark, status, placeholder, sendLabel, single, chips, onremovechip, oneditcontext, ask, context: context ? { count: contextCount, body: context } : undefined, project, inline, head, fill, big, pane, machine };
		untrack(() => (session.chatPin = pin));
	});
	onDestroy(() => (session.chatPin = null));
</script>

{@render children()}
