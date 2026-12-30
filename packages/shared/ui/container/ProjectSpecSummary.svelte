<script lang="ts" module>
	/** One acceptance criterion of a spec, as its summary lists it. */
	export interface SpecSummaryCriterion {
		text: string;
		done: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";

	interface Props {
		/** The spec's title: its first heading. */
		title: string;
		/** The goal: its first paragraph. */
		goal?: string;
		/** The first criteria; the rest is counted in `more`. */
		criteria?: SpecSummaryCriterion[];
		/** What the summary leaves out, as a sentence: "3 more criteria and a plan in 4 steps." */
		more?: string;
		/** "Open the spec": the whole text, to read and edit. Absent: not offered. */
		onopen?: () => void;
		openLabel?: string;
		/** The spec is still being read. */
		loading?: boolean;
		/** Why it cannot be shown; the title is still said. */
		error?: string | null;
		/** Said instead of the goal and the criteria when the spec holds neither. */
		empty?: string;
		/** Under the criteria: the progress of the work (`CriteriaProgress`), a notice. */
		children?: Snippet;
	}

	let { title, goal = "", criteria = [], more = "", onopen, openLabel = "Open the spec", loading = false, error = null, empty = "", children }: Props = $props();

	const blank = $derived(!goal && criteria.length === 0);
</script>

<!-- What a project's Spec section shows without opening the spec: its title, its goal and its first criteria. -->
<div class="flex min-w-0 flex-col gap-2 px-4 py-4" data-spec-summary aria-busy={loading}>
	{#if loading}
		<div class="flex flex-col gap-2.5" data-spec-summary-state="loading">
			{#each [42, 88, 64] as width (width)}<Skeleton width="{width}%" />{/each}
		</div>
	{:else}
		<h2 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]" data-spec-summary-title>{title}</h2>
		{#if error}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-spec-summary-state="error">{error}</p>
		{:else if blank}
			{#if empty}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-spec-summary-state="empty">{empty}</p>{/if}
		{:else}
			{#if goal}<p class="m-0 max-w-[68ch] text-(length:--text-md)/(--lh) text-fg [overflow-wrap:anywhere]" data-spec-summary-goal>{goal}</p>{/if}
			{#if criteria.length}
				<ul class="m-0 flex list-none flex-col gap-1.5 p-0 pt-1" aria-label="Acceptance criteria" data-spec-summary-criteria>
					{#each criteria as item, i (i)}
						<li class="flex min-w-0 items-start gap-2.5 text-(length:--text-md)/(--lh) text-fg" data-done={item.done ? "" : undefined}>
							<span class={["mt-0.5 grid size-5 flex-none place-items-center rounded-(--r-2) border", item.done ? "border-accent-text bg-accent-text text-bg" : "border-line-strong bg-(--panel)"]}>
								{#if item.done}<Icon name="check" size={14} label="Done" />{:else}<span class="sr-only">Open</span>{/if}
							</span>
							<span class="min-w-0 [overflow-wrap:anywhere]">{item.text}</span>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
		{#if more || onopen}
			<p class="m-0 pt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{more}
				{#if onopen}<button type="button" class="min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-spec-open onclick={() => onopen()}>{openLabel}</button>{/if}
			</p>
		{/if}
		{#if children}{@render children()}{/if}
	{/if}
</div>
