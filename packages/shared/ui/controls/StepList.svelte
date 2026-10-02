<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		steps: string[];
		/** Index of the step being edited; earlier ones show a ✓. */
		current: number;
		/** Called for steps up to and including `current`; later steps are not clickable. */
		onselect?: (index: number) => void;
		/** Caps label above the list, e.g. SET UP YOUR ORG. */
		heading?: string;
	}

	let { steps, current, onselect, heading }: Props = $props();
</script>

{#snippet row(step: string, i: number)}
	<span
		class={cx(
			"flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full font-mono text-[11px] font-semibold ring-1",
			i < current ? "bg-accent text-white ring-transparent" : i === current ? "bg-fg text-on-light ring-transparent" : "bg-transparent text-fg-4 ring-line-strong",
		)}
	>
		{i < current ? "✓" : i + 1}
	</span>
	<span class={cx("text-[13.5px]", i === current ? "text-fg" : i < current ? "text-fg-2" : "text-fg-4")}>{step}</span>
{/snippet}

<div class="flex flex-col gap-[4px]">
	{#if heading}<span class="mb-[10px] font-mono text-[10.5px] font-medium tracking-[.08em] text-fg-4">{heading}</span>{/if}
	<ol class="m-0 flex list-none flex-col gap-[4px] p-0">
		{#each steps as step, i (i)}
			{@const shape = cx("flex w-full items-center gap-[11px] rounded-[9px] px-[10px] py-[9px] text-left", i === current && "bg-accent/12")}
			<li aria-current={i === current ? "step" : undefined}>
				{#if onselect && i <= current}
					<button type="button" class={shape} onclick={() => onselect(i)}>{@render row(step, i)}</button>
				{:else}
					<div class={shape}>{@render row(step, i)}</div>
				{/if}
			</li>
		{/each}
	</ol>
</div>
