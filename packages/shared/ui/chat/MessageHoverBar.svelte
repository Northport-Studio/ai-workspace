<script lang="ts">
	import { QUICK_REACTIONS } from "../controls/MessageActions.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Popover from "../controls/Popover.svelte";

	/**
	 * The actions over a chat line on hover (Pane's `.p-msg-tools`): React, Reply in thread, Ask agent about this, Link to
	 * an object, Make an item, and ⋯ with Copy link, Pin, Edit, Delete and Mark unread. Each one is drawn only when its
	 * callback is given (a thread's replies have no Reply in thread; only the author may Edit or Delete).
	 */
	interface Props {
		onreact?: (emoji: string) => void;
		onreply?: () => void;
		onask?: () => void;
		onlink?: () => void;
		onitem?: () => void;
		oncopy?: () => void;
		/** Pin to the channel, or (`pinned`) take the pin off. */
		onpin?: () => void;
		pinned?: boolean;
		onedit?: () => void;
		ondelete?: () => void;
		onunread?: () => void;
		/** Insert into a doc: the message goes into one of the project's docs as a card. */
		ondoc?: () => void;
		/** Drawn in place (the design system's sheets): the bar shows without hovering its line. */
		inline?: boolean;
	}

	let { onreact, onreply, onask, onlink, onitem, oncopy, onpin, pinned = false, onedit, ondelete, onunread, ondoc, inline = false }: Props = $props();

	// ui-state: the quick reactions popover hangs off the React button while it is open
	let reactAt = $state<HTMLElement | null>(null);
	// ui-state: the ⋯ menu hangs off its button while it is open
	let moreAt = $state<HTMLElement | null>(null);
	const more = $derived(!!(oncopy || onpin || onedit || ondelete || onunread || ondoc));
	const run = (fn: (() => void) | undefined) => () => {
		moreAt = null;
		fn?.();
	};
</script>

<div class="p-msg-tools" class:inline role="toolbar" aria-label="Message actions" data-hover-bar>
	{#if onreact}<IconButton label="React" size={24} haspopup="dialog" expanded={!!reactAt} onclick={(e) => (reactAt = e.currentTarget as HTMLElement)}><Icon name="smile-plus" size={14} /></IconButton>{/if}
	{#if onreply}<IconButton label="Reply in thread" size={24} onclick={onreply}><Icon name="message-square-text" size={14} /></IconButton>{/if}
	{#if onask}<IconButton label="Ask agent about this" size={24} onclick={onask}><Icon name="bot" size={14} /></IconButton>{/if}
	{#if onlink}<IconButton label="Link to an object" size={24} onclick={onlink}><Icon name="link" size={14} /></IconButton>{/if}
	{#if onitem}<IconButton label="Make an item" size={24} onclick={onitem}><Icon name="list-todo" size={14} /></IconButton>{/if}
	{#if more}<IconButton label="More" size={24} haspopup="menu" expanded={!!moreAt} onclick={(e) => (moreAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" size={14} /></IconButton>{/if}
</div>

{#if reactAt && onreact}
	<Popover anchor={reactAt} placement="top-end" padding={8} label="React" onclose={() => (reactAt = null)}>
		<div class="quick">
			{#each QUICK_REACTIONS as emoji (emoji)}
				<button
					type="button"
					class="p-ib"
					aria-label="React {emoji}"
					onclick={() => {
						reactAt = null;
						onreact(emoji);
					}}>{emoji}</button
				>
			{/each}
		</div>
	</Popover>
{/if}

{#if moreAt}
	<Menu anchor={moreAt} placement="bottom-end" width={200} label="Message" onclose={() => (moreAt = null)}>
		{#if oncopy}<MenuItem icon="link" onselect={run(oncopy)}>Copy link</MenuItem>{/if}
		{#if onpin}<MenuItem icon="pin" onselect={run(onpin)}>{pinned ? "Unpin" : "Pin to channel"}</MenuItem>{/if}
		{#if onunread}<MenuItem icon="mail-open" onselect={run(onunread)}>Mark unread</MenuItem>{/if}
		{#if ondoc}<MenuItem icon="file-plus" onselect={run(ondoc)}>Insert into a doc</MenuItem>{/if}
		{#if onedit || ondelete}<MenuDivider />{/if}
		{#if onedit}<MenuItem icon="pencil" onselect={run(onedit)}>Edit</MenuItem>{/if}
		{#if ondelete}<MenuItem icon="trash-2" tone="danger" onselect={run(ondelete)}>Delete</MenuItem>{/if}
	</Menu>
{/if}

<style>
	@media (hover: none) and (max-width: 599px) {
		.p-msg-tools {
			position: static;
			display: flex;
			flex-wrap: wrap;
			margin-top: 6px;
			max-width: 100%;
			box-shadow: none;
			background: transparent;
		}
		.p-msg-tools :global(.p-ib) { min-width: 44px; min-height: 44px; }
	}
	.inline {
		position: static;
		display: inline-flex;
	}
	.quick {
		display: flex;
		gap: 2px;
	}
	.quick .p-ib {
		font-size: var(--text-lg);
		width: 32px;
		height: 32px;
	}
</style>
