<script lang="ts">
	/* The buttons of the chat's head: the terminal, the "…" menu, collapse, minimise, expand and close. */
	import { Icon, IconButton } from "@yard/shared/ui";
	import type { ChatController } from "./chat.svelte.ts";

	interface Props {
		chat: ChatController | null;
		canTerminal: boolean;
		onterminal: () => Promise<void>;
		/** The "…" menu has something to offer. */
		more: boolean;
		/** The "…" menu is open, hanging from this element. */
		moreAnchor: HTMLElement | null;
		oncollapse?: () => void;
		collapseShortcut?: string;
		/** The bar that puts the panel away. */
		onminimise?: () => void;
		shortcut?: string;
		expanded: boolean;
		ontogglefull?: () => void;
		/** A phone's sheet: a larger close button. */
		onclosesheet?: () => void;
	}

	let { chat, canTerminal, onterminal, more, moreAnchor = $bindable(), oncollapse, collapseShortcut, onminimise, shortcut, expanded, ontogglefull, onclosesheet }: Props = $props();
</script>

{#if chat && (canTerminal || (chat.inTerminal && chat.mine))}
	<span data-chat-open-terminal><IconButton label={chat.inTerminal ? "Show the terminal" : chat.terminalPending ? "Terminal opens after this turn" : "Open in terminal"} disabled={chat.openingTerminal} active={chat.inTerminal || chat.terminalPending} onclick={() => void onterminal()}><Icon name="square-terminal" size={18} /></IconButton></span>
{/if}
{#if more}
	<span data-chat-more><IconButton label="More chat actions" active={!!moreAnchor} onclick={(event) => (moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={20} /></IconButton></span>
{/if}
{#if oncollapse}
	<span class="flex" data-chat-collapse><IconButton label="Collapse the chat" shortcut={collapseShortcut} onclick={oncollapse}><Icon name="panel-right" size={16} /></IconButton></span>
{/if}
{#if onminimise}
	<!-- The bar puts the panel away, whatever chat it shows: it is not a close. A chat is closed for good by the × on its tab below. -->
	<IconButton label="Minimise chat" {shortcut} onclick={onminimise}><Icon name="minus" size={20} /></IconButton>
{/if}
{#if ontogglefull}
	<IconButton label={expanded ? "Shrink chat" : "Expand chat"} onclick={ontogglefull}><Icon name={expanded ? "restore" : "maximize"} size={18} /></IconButton>
{/if}
{#if onclosesheet}
	<IconButton label="Close chat" size={44} onclick={onclosesheet}><Icon name="x" size={20} /></IconButton>
{/if}
