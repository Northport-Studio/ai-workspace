<script lang="ts">
	import AvatarStack from "../AvatarStack.svelte";

	/** Under a message that has a thread (Pane's `.p-msg-replies`): "4 replies · last 11:20", who replied. */
	interface Props {
		replies: number;
		/** When the last reply came, as words ("11:20"); left out when it is not known. */
		last?: string | null;
		/** Who replied, newest first (up to three are drawn). */
		people?: readonly { id: string; name: string }[];
		/** Where the thread opens (`?thread=<id>`), or a press that opens it. */
		href?: string;
		onopen?: () => void;
		/** The thread is the one open. */
		open?: boolean;
	}

	let { replies, last = null, people = [], href, onopen, open = false }: Props = $props();
	const words = $derived(`${replies} ${replies === 1 ? "reply" : "replies"}`);
</script>

{#if href}
	<a class="p-msg-replies" {href} aria-current={open ? "true" : undefined} data-thread-summary onclick={onopen}>
		{@render inner()}
	</a>
{:else}
	<button type="button" class="p-msg-replies" aria-pressed={open} data-thread-summary onclick={onopen}>{@render inner()}</button>
{/if}

{#snippet inner()}
	{#if people.length}<AvatarStack people={[...people]} max={3} size={18} />{/if}
	<span>{words}</span>
	{#if last}<span class="p-c3">· last {last}</span>{/if}
{/snippet}

<style>
	button.p-msg-replies {
		border: 0;
		background: none;
		cursor: pointer;
		font: inherit;
		font-size: var(--text-sm);
	}
</style>
