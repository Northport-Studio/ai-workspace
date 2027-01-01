<script lang="ts">
	/* The Docs app's list (plan A27): the docs of the scope in the place the column picked (All, Recent, Drafted by agents). */
	import { page } from "$app/state";
	import { Breadcrumbs, Button, PageShell } from "@yard/shared/ui";
	import DocsList, { type DocsListRow } from "#lib/library/DocsList.svelte";
	import { type DocsPlace, getDocsApp } from "#lib/library/docs.svelte.ts";
	import { shortAgo } from "#lib/items/format.ts";
	import { getShareHost } from "#lib/share/share.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const app = getDocsApp();
	const share = getShareHost();
	const place = $derived((["recent", "agents"].includes(page.url.searchParams.get("place") ?? "") ? page.url.searchParams.get("place") : "all") as DocsPlace);
	const where = $derived(app.project ? app.project.name : "All projects");
	const title = $derived(place === "recent" ? "Recent" : place === "agents" ? "Drafted by agents" : "Docs");

	const rows = $derived(
		app.docs.shown(place).map(
			(r): DocsListRow => ({
				key: r.id,
				title: r.title,
				href: app.href(r),
				path: r.path,
				updated: r.updatedAt ? shortAgo(r.updatedAt) : "",
				madeBy: r.madeBy,
				project: app.project ? undefined : (app.projectOf(r.projectId)?.name ?? undefined),
				broken: r.broken,
			}),
		),
	);

	// Share in the top bar tells who can open the project's docs.
	$effect(() => {
		const project = app.project;
		if (!share || !project) return;
		return share.provide({ noun: "project", title: project.name, projectId: project.id, projectName: project.name, href: page.url.href, membersHref: `/${page.params.org}/${page.params.scope}/settings/members` });
	});
</script>

<svelte:head><title>{title} · {where}</title></svelte:head>

<PageShell>
	{#snippet lead()}<Breadcrumbs items={[{ label: where, href: `/${page.params.org}/${page.params.scope}` }, { label: title }]} label="Location" />{/snippet}
	{#snippet actions()}
		{#if app.newDoc}<Button variant="primary" size={viewport.phone ? "md" : "sm"} icon="square-pen" onclick={app.newDoc}>New doc</Button>{/if}
	{/snippet}
	{#if app.docs.error}
		<div class="p-empty"><div class="p-empty-title">Docs could not be read</div><div class="p-empty-text">{app.docs.error}</div></div>
	{:else}
		<DocsList {rows} loaded={app.docs.loaded} {where} query={app.docs.query} onnew={app.newDoc ?? undefined} />
	{/if}
</PageShell>
