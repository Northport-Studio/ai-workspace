<script lang="ts">
	/*
	 * The reactions under a message: one chip per emoji with its count, marked when one of them is the reader's.
	 * Pressing a chip adds the reader's reaction, or takes it back.
	 */
	import { cx } from "../cx.ts";

	interface Props {
		reactions: readonly { emoji: string; count: number; mine: boolean }[];
		ontoggle: (emoji: string) => void;
	}

	let { reactions, ontoggle }: Props = $props();
</script>

{#if reactions.length}
	<div class="mt-1 flex flex-wrap gap-1" data-message-reactions>
		{#each reactions as reaction (reaction.emoji)}
			<button
				type="button"
				class={cx(
					"flex items-center gap-1 rounded-full border px-2 py-0.5 text-(length:--text-sm)/(--lh)",
					reaction.mine ? "border-accent bg-accent/10 text-fg" : "border-line text-(--text-2) hover:bg-(--hover)",
				)}
				aria-pressed={reaction.mine}
				aria-label={`${reaction.emoji} ${reaction.count}${reaction.mine ? ", yours" : ""}`}
				onclick={() => ontoggle(reaction.emoji)}
				data-reaction={reaction.emoji}
			>
				<span>{reaction.emoji}</span><span class="tabular-nums">{reaction.count}</span>
			</button>
		{/each}
	</div>
{/if}
