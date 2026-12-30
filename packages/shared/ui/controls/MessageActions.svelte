<script lang="ts" module>
	/** The reactions offered at a click; any other emoji can still be sent through the API. */
	export const QUICK_REACTIONS = ["👍", "❤️", "😄", "🎉", "👀", "✅"] as const;
</script>

<script lang="ts">
	/*
	 * The actions on one message, shown when it is hovered or focused: React, Reply in thread, Use in… (when it has
	 * files), Make a task, Link, Comment, and More (pin, copy text, and for the author edit and delete). What each does
	 * is the caller's.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "./Menu.svelte";
	import MenuDivider from "./MenuDivider.svelte";
	import MenuItem from "./MenuItem.svelte";
	import UseInMenu from "./UseInMenu.svelte";

	interface Props {
		onreact: (emoji: string) => void;
		onmaketask: () => void;
		onlink: () => void;
		oncomment: () => void;
		onpin: () => void;
		oncopy: () => void;
		/** Left out inside a thread, where every message already is a reply. */
		onreply?: () => void;
		/** The reader's projects, when the message has files: "Use in…" adds them to the one picked. */
		projects?: { id: string; title: string }[];
		onuse?: (projectId: string) => void;
		busy?: boolean;
		pinned?: boolean;
		/** Only the author edits and deletes. */
		onedit?: () => void;
		ondelete?: () => void;
		/** Kept shown (on a touch screen, or while one of its menus is open). */
		shown?: boolean;
	}

	let { onreact, onmaketask, onlink, oncomment, onpin, oncopy, onreply, projects, onuse, busy = false, pinned = false, onedit, ondelete, shown = false }: Props = $props();

	let reactAt = $state<HTMLElement | null>(null);
	let moreAt = $state<HTMLElement | null>(null);
	let reacting = $state(false);
	let more = $state(false);
	const open = $derived(shown || reacting || more);
</script>

<div
	class="flex items-center gap-0.5 rounded-control border border-line bg-surface p-0.5 shadow-overlay transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100 {open ? 'opacity-100' : 'opacity-0'}"
	role="toolbar"
	aria-label="Message actions"
	data-message-actions
>
	<span bind:this={reactAt} class="inline-flex"><IconButton label="React" size={24} onclick={() => (reacting = !reacting)} data-action="react"><Icon name="smile-plus" size={14} /></IconButton></span>
	{#if onreply}<IconButton label="Reply in thread" size={24} onclick={onreply} data-action="reply"><Icon name="reply" size={14} /></IconButton>{/if}
	{#if projects && onuse}<UseInMenu compact {projects} {busy} onpick={onuse} />{/if}
	<IconButton label="Make a task" size={24} onclick={onmaketask} data-action="task"><Icon name="circle-check" size={14} /></IconButton>
	<IconButton label="Copy link" size={24} onclick={onlink} data-action="link"><Icon name="link" size={14} /></IconButton>
	<IconButton label="Comment" size={24} onclick={oncomment} data-action="comment"><Icon name="message-circle" size={14} /></IconButton>
	<span bind:this={moreAt} class="inline-flex"><IconButton label="More" size={24} onclick={() => (more = !more)} data-action="more"><Icon name="ellipsis" size={14} /></IconButton></span>
</div>

{#if reacting && reactAt}
	<Menu anchor={reactAt} placement="bottom-start" width={220} label="React" onclose={() => (reacting = false)}>
		<div class="flex flex-wrap gap-1 p-1">
			{#each QUICK_REACTIONS as emoji (emoji)}
				<button
					type="button"
					class="rounded-control px-1.5 py-1 text-base hover:bg-surface-hover focus-visible:bg-surface-hover"
					aria-label={`React with ${emoji}`}
					onclick={() => {
						reacting = false;
						onreact(emoji);
					}}>{emoji}</button
				>
			{/each}
		</div>
	</Menu>
{/if}
{#if more && moreAt}
	<Menu anchor={moreAt} placement="bottom-end" width={200} label="More" onclose={() => (more = false)}>
		<MenuItem icon="pin" onselect={onpin}>{pinned ? "Unpin" : "Pin"}</MenuItem>
		<MenuItem icon="copy" onselect={oncopy}>Copy text</MenuItem>
		{#if onedit || ondelete}
			<MenuDivider />
			{#if onedit}<MenuItem icon="pencil" onselect={onedit}>Edit</MenuItem>{/if}
			{#if ondelete}<MenuItem icon="trash-2" tone="danger" onselect={ondelete}>Delete</MenuItem>{/if}
		{/if}
	</Menu>
{/if}
