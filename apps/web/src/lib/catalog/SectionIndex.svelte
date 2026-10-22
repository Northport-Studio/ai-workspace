<script lang="ts">
	/*
	 * A section of the catalogue whose components all have stories: the list of them, each a link to its live
	 * instance with controls (`?c=`), with the one-line note its story gives.
	 */
	import { collectStories } from "./story.ts";

	interface Props {
		/** The section's id in the registry. */
		section: string;
		/** Its components: the section's covers. */
		names: readonly string[];
	}

	let { section, names }: Props = $props();

	const STORIES = collectStories();
	const rows = $derived([...new Set([...names, ...STORIES.filter((s) => s.section === section).map((s) => s.component)])].sort().map((name) => ({ name, note: STORIES.find((s) => s.component === name)?.note ?? "" })));
</script>

<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0" data-section-index={section}>
	{#each rows as row (row.name)}
		<li class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5">
			<a class="flex-none text-body font-medium text-accent-text" href={`?c=${row.name}`}>{row.name}</a>
			{#if row.note}<span class="min-w-0 flex-1 text-small text-fg-muted">{row.note}</span>{/if}
		</li>
	{/each}
</ul>
