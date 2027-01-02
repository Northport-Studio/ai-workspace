<script lang="ts">
	/*
	 * Prototypes (A44): `/[org]/[scope]/prototypes` lists a project's prototypes as cards. One opens in its viewer
	 * (`prototypes/<name>`). The page makes the system (`#lib/prototypes/prototypes-list.svelte.ts`) and hands its
	 * fields to `PrototypesList`.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState, PageShell, SearchField } from "@yard/shared/ui";
	import { AgentWorkState } from "#lib/automations/agent-work.svelte.ts";
	import BeingMade from "#lib/automations/BeingMade.svelte";
	import PrototypesList, { type PrototypeAction } from "#lib/prototypes/PrototypesList.svelte";
	import { prototypesApi } from "#lib/prototypes/client.ts";
	import { PrototypesListState, type PrototypeRow } from "#lib/prototypes/prototypes-list.svelte.ts";
	import { trashPrototype } from "#lib/prototypes/trash.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const list = new PrototypesListState(prototypesApi);
	const projectId = $derived(project?.id);
	const making = new AgentWorkState("prototype", () => (projectId ? [projectId] : []));
	$effect(() => making.follow());
	// ui-state: the clock the relative times are read against, ticking once a minute
	let now = $state(Date.now());

	$effect(() => {
		if (org.org?.id) void untrack(() => scopes.load());
	});
	$effect(() => {
		const id = project?.id;
		// Read again when an agent starts or ends one: what it made is there then.
		void making.rows.length;
		if (id) untrack(() => void list.load(id));
	});
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(t);
	});

	const href = (row: PrototypeRow) => `/${slug}/${scope}/prototypes/${encodeURIComponent(row.key)}`;

	function act(action: PrototypeAction, row: PrototypeRow) {
		if (action === "open") void goto(href(row));
		else if (action === "browser") window.open(href(row), "_blank", "noopener");
		else if (action === "copy") void navigator.clipboard.writeText(new URL(href(row), page.url.href).href).then(() => toasts.show("Link copied"));
		else if (action === "files" && row.path) void goto(filesHref(slug, scope, row.path.split("/").slice(0, -1).join("/")));
		else if (action === "trash" && row.path && project) {
			const id = project.id;
			void trashPrototype(row.id, row.title, () => void list.load(id)).then((gone) => gone && list.drop(row.id));
		}
	}
</script>

<svelte:head><title>Prototypes · Yard</title></svelte:head>

<div class="protos-page" data-prototypes-page>
	<PageShell title="Prototypes">
		{#snippet actions()}
			{#if project && list.rows.length}
				{#if list.archivedCount}<label class="p-check"><input type="checkbox" bind:checked={list.archived} /> Archived</label>{/if}
				<div class="search"><SearchField value={list.query} onchange={(q) => (list.query = q)} placeholder="Search prototypes" /></div>
			{/if}
		{/snippet}

		<div class="body">
			{#if scopes.error}
				<EmptyState size="page" title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
			{:else if scopes.loaded && project === undefined}
				<EmptyState size="page" title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
			{:else if scopes.loaded && project === null}
				<EmptyState size="page" title="Pick a project" icon="pen-tool">Each project has its own prototypes. Open one to see them.</EmptyState>
			{:else}
				<BeingMade rows={making.rows} href={(r) => (r.key ? `/${slug}/${scope}/items/${r.key}` : r.chatId ? `/${slug}/chat/agent/${r.chatId}` : null)} />
				<PrototypesList rows={list.shown} {href} loading={!list.loaded} error={list.error} filtered={list.filtered} {now} onaction={act} />
			{/if}
		</div>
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
	.body {
		padding: 20px;
	}
	.body > :global([data-being-made]) {
		margin-bottom: 16px;
	}
	.search {
		width: 240px;
	}
	@media (max-width: 640px) {
		.body {
			padding: 14px;
		}
		.search {
			width: 160px;
		}
	}
</style>
