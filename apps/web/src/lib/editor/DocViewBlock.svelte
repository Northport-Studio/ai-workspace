<script lang="ts">
	/**
	 * A view block in a doc: a mod's `doc.block` view, drawn by its slot, or a stored entity (a chart live or as a
	 * snapshot, anything else as a card that opens it).
	 */
	import { Icon, ViewRenderer } from "@yard/shared/ui";
	import type { ViewBlock } from "@yard/shared/doc";
	import { api, unwrap } from "#lib/api.ts";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { entityBlock, type EntityBlock } from "./view-block.ts";
	import { viewBlockHost } from "./view-block-host.svelte.ts";

	interface Props {
		block: ViewBlock | null;
	}

	let { block }: Props = $props();

	const host = viewBlockHost;
	const ws = $derived(host.workspaceId);
	const known = $derived(!!block?.view && viewRegistry.forSlot("doc.block").some((v) => v.key === block.view));

	let entity = $state.raw<EntityBlock | null>(null);
	let failed = $state(false);

	$effect(() => {
		const key = block?.entity;
		const at = ws;
		entity = null;
		failed = false;
		if (!key || !at) return;
		let gone = false;
		unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws: at, entity: key } } }))
			.then((found) => !gone && (entity = entityBlock(found)))
			.catch(() => !gone && (failed = true));
		return () => (gone = true);
	});

	const openHref = $derived(block?.entity ? `/everything?q=${encodeURIComponent(block.label || block.entity)}` : null);
	const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
</script>

<div class="my-2 flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-surface p-3" data-doc-view-block={block?.view || block?.entity || ""} data-mode={block?.mode ?? ""}>
	{#if !block}
		<p class="text-small text-fg-muted">This block could not be read.</p>
	{:else if block.view}
		{#if !ws}
			<p class="text-small text-fg-muted">{block.label || block.view}</p>
		{:else if known}
			<ViewSlot workspaceId={ws} slot="doc.block" only={block.view} showTitle open={(ref) => host.open(ref)} />
		{:else}
			<p class="text-small text-fg-muted">The view <code>{block.view}</code> is not installed here. Its mod may be off for you or this project.</p>
		{/if}
	{:else}
		<div class="flex min-w-0 items-center gap-2 text-small text-fg-muted">
			<Icon name={block.kind === "chart" || entity?.view ? "activity" : "tag"} size={14} />
			<span class="min-w-0 flex-1 truncate">{entity?.label || block.label || block.entity}</span>
			{#if block.mode === "snapshot" || entity?.snapshotAt}
				<span class="rounded-control bg-surface-hover px-1.5 py-0.5 text-xs" data-view-block-snapshot>Snapshot {day(entity?.snapshotAt || block.at)}</span>
			{:else}
				<span class="rounded-control bg-surface-hover px-1.5 py-0.5 text-xs">Live</span>
			{/if}
			{#if openHref}<button type="button" class="text-fg hover:underline" onclick={() => host.open({ href: openHref })}>Open</button>{/if}
		</div>
		{#if failed}
			<p class="text-small text-fg-muted">It could not be loaded: it may have been deleted, or you cannot see it.</p>
		{:else if !entity}
			<p class="text-small text-fg-muted" aria-busy="true">Loading…</p>
		{:else if entity.view}
			<ViewRenderer view={entity.view} scope={entity.scope} host={{ onaction: () => {}, onopen: (row) => host.open(row), markdown: renderMarkdown }} />
		{/if}
	{/if}
</div>
