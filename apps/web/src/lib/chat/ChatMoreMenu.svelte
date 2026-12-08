<script lang="ts">
	/* The head's "…" menu: starting one's own chat from someone else's, the chat log, clearing the conversation. */
	import { Menu, MenuItem } from "@yard/shared/ui";
	import type { ChatController } from "./chat.svelte.ts";
	import type { ScopeContainer } from "./chat-panel.ts";

	interface Props {
		/** The menu is open, hanging from this element. */
		anchor: HTMLElement | null;
		chat: ChatController;
		blocked: boolean;
		working: boolean;
		clearable: boolean;
		onstartown?: () => void;
		/** A project chat's log on the workspace canvas. */
		logged?: ScopeContainer | null;
		onchatlog: (id: string) => void;
		onclear?: () => void;
	}

	let { anchor = $bindable(), chat, blocked, working, clearable, onstartown, logged, onchatlog, onclear }: Props = $props();
</script>

{#if anchor}
	<Menu {anchor} placement="bottom-end" width={240} label="Chat actions" onclose={() => (anchor = null)}>
		{#if onstartown}
			<MenuItem disabled={blocked || chat.forking || chat.continuing} onselect={onstartown}>Start my own chat from this one</MenuItem>
		{/if}
		{#if logged}
			<MenuItem onselect={() => onchatlog(logged.id)}><span data-chat-log-item>{logged.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</span></MenuItem>
		{/if}
		{#if onclear}
			<MenuItem tone="danger" disabled={!clearable || working} onselect={onclear}>Clear conversation</MenuItem>
		{/if}
	</Menu>
{/if}
