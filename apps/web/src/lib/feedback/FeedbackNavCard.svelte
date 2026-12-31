<script lang="ts">
	import { Badge } from "@yard/shared/ui";
	import type { FeedbackCardRow } from "./nav-card.svelte.ts";

	/**
	 * The Feedback rail entry's hover card: New and Open, each a count and its latest entries.
	 * Stateless: `FeedbackNavCardState` in; each section heads to the inbox filtered to it.
	 */
	let {
		rows,
		loading = false,
		noProject = false,
		href,
		listHref,
	}: {
		rows: FeedbackCardRow[];
		loading?: boolean;
		noProject?: boolean;
		/** One entry in the inbox. */
		href: (id: string) => string;
		/** The inbox with a state filter. */
		listHref: (state: string) => string;
	} = $props();
</script>

<div class="fb-card" data-feedback-nav-card>
	{#if noProject}
		<p class="p-row-meta">Feedback is kept per project: pick one to see its inbox.</p>
	{:else if !rows.length}
		<p class="p-row-meta">{loading ? "Loading…" : "No feedback yet"}</p>
	{/if}
	{#if !noProject}
		{#each rows as section (section.id)}
			<div class="p-list" role="group" aria-label={section.label}>
				<a class="p-list-head" href={listHref(section.state)}>
					<span class="grow">{section.label}</span>
					<Badge tone={section.id === "new" && section.count ? "warning" : "outline"}>{section.count}</Badge>
				</a>
				{#each section.entries as entry (entry.id)}
					<a class="p-row p-row-tight" href={href(entry.id)}>
						<span class="p-row-meta">{entry.kind === "bug" ? "Bug" : entry.kind === "feature" ? "Idea" : "Other"}</span>
						<span class="p-row-title">{entry.title}</span>
					</a>
				{:else}
					<p class="p-row-meta empty">{section.id === "new" ? "Nothing new came in." : "No open feedback."}</p>
				{/each}
			</div>
		{/each}
	{/if}
</div>

<style>
	.fb-card {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 300px;
	}
	.p-list-head,
	.p-row {
		color: inherit;
		text-decoration: none;
	}
	.grow {
		flex: 1;
	}
	.empty {
		padding: 2px 8px;
	}
</style>
