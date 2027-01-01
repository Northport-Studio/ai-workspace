<script lang="ts">
	/*
	 * Prototypes (A44): `/[org]/[scope]/prototypes` lists a project's prototypes, the `.yproto` bundles and the ones
	 * still kept as canvas blocks. A tile opens its player (`prototypes/<name>`). The page makes the system
	 * (`#lib/prototypes/prototypes-list.svelte.ts`) and hands its fields to `PrototypesList`.
	 */
	import { page } from "$app/state";
	import { EmptyState, PageShell, SearchField, Segmented } from "@yard/shared/ui";
	import PrototypesList from "#lib/prototypes/PrototypesList.svelte";
	import { prototypesApi } from "#lib/prototypes/client.ts";
	import { PrototypesListState, type PrototypeRow, type SourceFilter } from "#lib/prototypes/prototypes-list.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const list = new PrototypesListState(() => project?.id ?? null, prototypesApi);
	// ui-state: the clock the relative times are read against, ticking once a minute
	let now = $state(Date.now());

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!scopes.loaded || !project) return;
		void list.load();
	});
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(t);
	});

	const SOURCES = $derived<{ value: SourceFilter; label: string }[]>([
		{ value: "all", label: `All ${list.counts.all}` },
		{ value: "bundle", label: `Bundles ${list.counts.bundle}` },
		{ value: "canvas", label: `On the canvas ${list.counts.canvas}` },
	]);
	const href = (row: PrototypeRow) => `/${page.params.org}/${scope}/prototypes/${encodeURIComponent(row.key)}`;
</script>

<svelte:head><title>Prototypes · Yard</title></svelte:head>

<div class="protos-page" data-prototypes-page>
	<PageShell title="Prototypes">
		{#snippet actions()}
			<span class="p-c3">screens, video and voice in rounds, made by agents</span>
		{/snippet}

		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if scopes.loaded && project === null}
			<EmptyState title="Pick a project" icon="pen-tool">Prototypes live in a project's `.yard/prototypes` folder. Open a project to see its prototypes.</EmptyState>
		{:else}
			<div class="stack">
				<div class="p-hstack bar">
					<Segmented items={SOURCES} value={list.source} onchange={(v) => (list.source = v as SourceFilter)} size="sm" role="radio" label="Kept as" />
					<label class="p-check"><input type="checkbox" bind:checked={list.archived} /> Archived</label>
					<span class="grow"></span>
					<div class="search"><SearchField value={list.query} onchange={(q) => (list.query = q)} placeholder="Search prototypes" /></div>
				</div>
				{#if list.libraryError}<div class="p-alert warning" role="status"><div class="p-alert-title">The prototypes on the canvas could not be read</div><div>{list.libraryError}</div></div>{/if}
				<PrototypesList rows={list.shown} {href} loading={list.loading || !list.loaded} error={list.error} filtered={list.filtered} {now} />
			</div>
		{/if}
	</PageShell>
</div>

<style>
	.protos-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the only column. */
	.protos-page > :global(.p-main) {
		grid-area: auto;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.bar {
		flex-wrap: wrap;
		gap: 8px;
	}
	.grow {
		flex: 1;
	}
	.search {
		width: 260px;
	}
	@media (max-width: 640px) {
		.search {
			width: 100%;
		}
	}
</style>
