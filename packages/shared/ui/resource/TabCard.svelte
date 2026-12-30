<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	/** What a tab's card says: the whole name, its kind, how it stands, and what is useful for the kind. */
	export interface TabCardView {
		title: string;
		icon?: IconName;
		/** "Project", "Doc", "File". */
		kind?: string;
		status?: { label: string; tone?: StatusTone };
		/** What the page holds, in a sentence: for a page tab (Feedback, Monitors), whose name says little on its own. */
		summary?: string;
		/** Repositories, a path, a branch. */
		facts?: { label: string; value: string; mono?: boolean }[];
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	let { title, icon, kind, status, summary, facts = [] }: TabCardView = $props();
</script>

<div class="flex w-[300px] max-w-[calc(100vw-16px)] flex-col gap-2 p-3 text-(length:--text-sm)/(--lh) text-fg" data-tab-card>
	<div class="flex min-w-0 items-start gap-2">
		{#if icon}<Icon name={icon} size={16} class="mt-px flex-none text-(--text-2)" />{/if}
		<span class="min-w-0 flex-1 break-words font-semibold" data-tab-card-title>{title}</span>
	</div>
	{#if kind || status}
		<div class="flex min-w-0 items-center gap-2 text-(--text-2)">
			{#if kind}<span data-tab-card-kind>{kind}</span>{/if}
			{#if status}<span class="ml-auto min-w-0"><Status label={status.label} tone={status.tone ?? "neutral"} /></span>{/if}
		</div>
	{/if}
	{#if summary}<p class="m-0 text-(--text-2)" data-tab-card-summary>{summary}</p>{/if}
	{#if facts.length}
		<dl class="m-0 flex flex-col gap-1 border-t border-line pt-2">
			{#each facts as fact, index (index)}
				<div class="flex min-w-0 gap-2">
					<dt class="flex-none text-(--text-2)">{fact.label}</dt>
					<dd class={["m-0 ml-auto min-w-0 break-all text-right", fact.mono && "font-mono"]}>{fact.value}</dd>
				</div>
			{/each}
		</dl>
	{/if}
</div>
