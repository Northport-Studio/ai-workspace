<script lang="ts">
	import Icon from "../Icon.svelte";

	/** The reactions under a message (Pane's `.p-react`): each a toggle of mine, and one more to add. */
	interface Props {
		reactions: readonly { emoji: string; count: number; mine: boolean }[];
		/** Adds my reaction, or takes it back. */
		onreact?: (emoji: string) => void;
		/** "Add reaction": opens the picker (by the button it came from). */
		onadd?: (anchor: HTMLElement) => void;
		class?: string;
	}

	let { reactions, onreact, onadd, class: klass = "" }: Props = $props();
</script>

{#if reactions.length}
	<div class={["bar", klass]} data-reactions>
		{#each reactions as r (r.emoji)}
			<button type="button" class={["p-react", r.mine && "on"]} aria-pressed={r.mine} aria-label="{r.emoji} {r.count}{r.mine ? ', yours' : ''}" onclick={() => onreact?.(r.emoji)}>
				<span aria-hidden="true">{r.emoji}</span><span class="p-num">{r.count}</span>
			</button>
		{/each}
		{#if onadd}
			<button type="button" class="p-react add" aria-label="Add reaction" title="Add reaction" onclick={(e) => onadd(e.currentTarget)}><Icon name="smile-plus" size={14} /></button>
		{/if}
	</div>
{/if}

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 4px;
	}
	.p-react {
		border: 0;
		cursor: pointer;
	}
	.add {
		color: var(--text-3);
	}
</style>
