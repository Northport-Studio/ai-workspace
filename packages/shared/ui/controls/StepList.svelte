<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		steps: string[];
		/** Index of the step being edited; earlier ones show a check mark. */
		current: number;
		/** Called for steps up to and including `current`; later steps are not clickable. */
		onselect?: (index: number) => void;
		/** Sentence-case heading above the list, e.g. "Set up your organization". */
		heading?: string;
	}

	let { steps, current, onselect, heading }: Props = $props();
</script>

{#snippet row(step: string, i: number)}
	<span class={cx("grid w-5 flex-none place-items-center text-small", i < current ? "text-ok-text" : "text-fg-muted")}>
		{#if i < current}<Icon name="check" size={16} label="Done" />{:else}{i + 1}.{/if}
	</span>
	<span class={cx("text-body", i === current ? "font-medium text-fg" : i < current ? "text-fg" : "text-fg-muted")}>{step}</span>
{/snippet}

<div class="flex flex-col gap-1">
	{#if heading}<span class="text-small font-medium text-fg-muted">{heading}</span>{/if}
	{#if steps.length > 0}
		<span class="mb-2 text-small text-fg-muted">Step {Math.min(current + 1, steps.length)} of {steps.length}</span>
	{/if}
	<ol class="m-0 flex list-none flex-col gap-0.5 p-0">
		{#each steps as step, i (i)}
			{@const shape = cx("flex min-h-9 w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left", i === current && "bg-surface-active")}
			<li aria-current={i === current ? "step" : undefined}>
				{#if onselect && i <= current}
					<button type="button" class={cx(shape, i !== current && "hover:bg-surface-hover")} onclick={() => onselect(i)}>{@render row(step, i)}</button>
				{:else}
					<div class={shape}>{@render row(step, i)}</div>
				{/if}
			</li>
		{/each}
	</ol>
</div>
