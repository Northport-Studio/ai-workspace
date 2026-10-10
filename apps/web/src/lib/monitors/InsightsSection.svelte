<script lang="ts">
	import { Button, EmptyState } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { MonitorsViewState } from "./view.svelte.ts";

	interface Props {
		view: MonitorsViewState;
		base: string;
		canEdit: boolean;
	}

	let { view, base, canEdit }: Props = $props();
	const store = $derived(view.store);
	const sourceName = (id: string) => view.sources.find((s) => s.id === id)?.name ?? "a database";
</script>

<div class="flex flex-col gap-6" data-monitors-insights>
	{#if !store.loaded.has("boards")}
		<p class="m-0 text-body text-fg-muted">Loading insight boards…</p>
	{:else if store.errors.boards}
		<p class="m-0 text-body text-danger-text" role="alert">The insight boards could not be read: {store.errors.boards}</p>
	{:else if store.boards.length === 0}
		<EmptyState title="No insight boards yet" size="page">
			An insight board asks a database of yours questions in plain words. Your own agent account writes one read-only SELECT for each, the runner runs it, and the answer is kept as a card that refreshes on its own.
		</EmptyState>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each store.boards as board (board.id)}
				<li class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 border-b border-line py-3" data-board-row={board.id}>
					<a href="{base}/monitors/insights/{board.id}" class="flex min-w-[220px] flex-1 flex-col gap-0.5 no-underline">
						<span class="truncate text-body font-medium text-fg">{board.name}</span>
						<span class="truncate text-small text-fg-muted">From {sourceName(board.sourceId)}, {board.cardCount} {board.cardCount === 1 ? "card" : "cards"}</span>
					</a>
					<span class="text-small text-fg-muted">{board.refreshMinutes ? `Refreshes every ${board.refreshMinutes >= 60 ? `${Math.round(board.refreshMinutes / 60)} h` : `${board.refreshMinutes} min`}` : "Refreshed by hand"}</span>
					<span class="w-36 text-small text-fg">{board.lastRefreshedAt ? `Refreshed ${relativeTime(board.lastRefreshedAt)}` : "Not refreshed yet"}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<section class="flex flex-col gap-2" data-insight-sources>
		<h2 class="m-0 text-body font-semibold">Databases</h2>
		{#if view.sources.length}
			<ul class="m-0 flex list-none flex-col p-0">
				{#each view.sources as source (source.id)}
					<li class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2 text-small">
						<span class="font-medium text-fg">{source.name}</span>
						<span class="font-mono text-fg-muted">{source.display}</span>
						<span class="text-fg-muted">{source.introspectedAt ? `${source.tables.length} tables read ${relativeTime(source.introspectedAt)}` : "Tables not read yet"}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-small text-fg-muted">None yet. A board reads from a Postgres database you connect here; its address and password are sealed, and queries run read-only on this workspace's runner.</p>
		{/if}
		{#if canEdit}<div><Button variant="secondary" size="sm" onclick={() => view.open("source")}>Connect a database</Button></div>{/if}
	</section>
</div>
