<script lang="ts">
	/*
	 * Library: clips with where each came from (build, commit, project, how it was captured), an outdated badge when
	 * it shows an older build than the newest, and where it is used; then the voice library: phrases with their takes,
	 * how often they were used and until when they may be.
	 */
	import { Status, Tag } from "@yard/shared/ui";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const short = (commit: string | undefined) => (commit ? commit.slice(0, 7) : null);
</script>

<section class="flex flex-col gap-3" data-studio-clips>
	<h2 class="m-0 text-h3 font-normal">Clips {#if studio.newest}<span class="text-small text-fg-muted">· newest build {studio.newest}</span>{/if}</h2>
	{#if !studio.clips.length}
		<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted">No clips yet. Agents capture them from builds, and record where each came from.</p>
	{:else}
		<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0">
			{#each studio.clips as clip (clip.id)}
				{@const project = studio.project(clip.source.project_id)}
				<li class="flex flex-col gap-1.5 border-b border-line px-4 py-3 last:border-b-0" data-studio-clip={clip.id} data-outdated={clip.outdated ? "" : undefined}>
					<div class="flex items-center gap-2">
						<span class="min-w-0 flex-1 truncate text-body font-medium">{clip.title}</span>
						{#if clip.outdated}<Status variant="chip" tone="warn" label="Outdated" />{/if}
						{#if clip.usedIn.length}<span class="text-small text-fg-muted">Used in {clip.usedIn.length}</span>{/if}
					</div>
					<p class="m-0 flex flex-wrap gap-x-3 gap-y-0.5 text-small text-fg-muted" data-studio-source>
						{#if clip.source.build}<span>Build {clip.source.build}</span>{/if}
						{#if clip.source.commit}<span class="font-mono">{short(clip.source.commit)}</span>{/if}
						{#if project}<span>{project.title}</span>{:else if clip.source.project_id}<span>Closed project</span>{/if}
						{#if clip.source.captured_by}<span>Captured by {clip.source.captured_by}</span>{/if}
						{#if clip.source.recipe}<span class="truncate">Recipe: {clip.source.recipe}</span>{/if}
					</p>
					{#if clip.tags.length}<div class="flex flex-wrap gap-1">{#each clip.tags as tag (tag)}<Tag>{tag}</Tag>{/each}</div>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="flex flex-col gap-3" data-studio-voice>
	<h2 class="m-0 text-h3 font-normal">Voice library</h2>
	{#if !studio.phrases.length}
		<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted">No phrases yet. Keep takes like “Wishlist it now on Steam” so short outros don't need a new recording.</p>
	{:else}
		<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0">
			{#each studio.phrases as phrase (phrase.id)}
				<li class="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0" data-studio-phrase={phrase.id}>
					<div class="flex items-center gap-2">
						<span class="min-w-0 flex-1 truncate text-body font-medium">“{phrase.text}”</span>
						{#if phrase.expired}<Status variant="chip" tone="danger" label="Ended" />{/if}
					</div>
					<p class="m-0 flex flex-wrap gap-x-3 text-small text-fg-muted">
						<span data-studio-takes>{phrase.takes.length} {phrase.takes.length === 1 ? "take" : "takes"}</span>
						<span data-studio-used>Used {phrase.used} {phrase.used === 1 ? "time" : "times"}</span>
						{#if phrase.until}<span data-studio-until>Until {phrase.until}</span>{/if}
					</p>
					{#if phrase.tags.length}<div class="flex flex-wrap gap-1">{#each phrase.tags as tag (tag)}<Tag>{tag}</Tag>{/each}</div>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
