<!--
	A project's canvases (A53): its main canvas, then each canvas made in it, with who made it and whether this person
	may edit it. Stateless: the page passes `canvasPage`'s entries and builds each one's address.
-->
<script lang="ts">
	import { EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import type { CanvasEntry } from "./canvas-page.svelte.ts";

	interface Props {
		entries: readonly CanvasEntry[];
		href: (entry: CanvasEntry) => string;
		/** The one open now. */
		current?: string | null;
		loading?: boolean;
	}

	let { entries, href, current = null, loading = false }: Props = $props();
</script>

{#if loading && entries.length <= 1}
	<div class="pad">{#each [80, 64, 72] as w (w)}<Skeleton width="{w}%" height="28px" />{/each}</div>
{:else if !entries.length}
	<EmptyState title="No canvases" icon="layout-dashboard">A canvas is a board of notes, pictures, links and blocks. The project's main one is always there.</EmptyState>
{:else}
	<ul class="rows" data-canvases-list={entries.length}>
		{#each entries as entry (entry.key)}
			<li>
				<a class:on={entry.key === current} href={href(entry)} aria-current={entry.key === current ? "page" : undefined} data-canvas-entry={entry.key}>
					<span class="p-kind sm" aria-hidden="true"><Icon name="layout-dashboard" size="sm" /></span>
					<span class="p-cellstack grow">
						<span class="p-int-name">{entry.name}</span>
						<span class="p-c3">{entry.key === "main" ? "The project's own canvas" : entry.by ? `Made by ${entry.by}` : "A canvas of the project"}</span>
					</span>
					{#if entry.readOnly}<span class="p-badge outline">View only</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.pad {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px;
	}
	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: 100%;
	}
	.rows a {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 10px;
		border-radius: var(--r-2);
		color: inherit;
		text-decoration: none;
	}
	.rows a:hover {
		background: var(--hover);
	}
	.rows a.on {
		background: var(--select-soft);
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
</style>
