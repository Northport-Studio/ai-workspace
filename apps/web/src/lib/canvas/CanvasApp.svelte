<!--
	The Canvas app (A53): one of a project's canvases, full page, with a switcher to its other canvases and the list.
	Stateless: the route makes `canvasPage(...)` and passes it here with the addresses.

	Seam: ObjectPage (lib/objects/ObjectPage.svelte) does not exist yet. When it does, this head becomes the object
	page's head and the canvas its "Canvas" tab; the body below stays as it is.
-->
<script lang="ts">
	import { Button, EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import WorkspaceCanvas from "./WorkspaceCanvas.svelte";
	import CanvasesList from "./CanvasesList.svelte";
	import SessionDialogs from "#lib/workspace/SessionDialogs.svelte";
	import type { CanvasEntry, CanvasPage } from "./canvas-page.svelte.ts";

	interface Props {
		page: CanvasPage;
		/** The canvas open now: `main` or a canvas id. */
		current: string;
		href: (key: string) => string;
		/** The list of canvases is shown instead of a canvas. */
		listing?: boolean;
		listHref: string;
		phone: boolean;
		narrow: boolean;
	}

	let { page, current, href, listing = false, listHref, phone, narrow }: Props = $props();

	const entry = $derived(page.entries.find((e) => e.key === current) ?? null);
	const title = $derived(listing ? "Canvases" : (entry?.name ?? (current === "main" ? "Main canvas" : "Canvas")));
	const entryHref = (e: CanvasEntry) => href(e.key);
</script>

<div class="canvas-app" class:phone data-canvas-app={current}>
	<header class="head p-hstack">
		<span class="p-kind sm" aria-hidden="true"><Icon name="layout-dashboard" size="sm" /></span>
		<h1 class="p-int-name p-ell title">{title}</h1>
		{#if !listing && (page.readOnly || entry?.readOnly)}<span class="p-badge outline">View only</span>{/if}
		<span class="grow"></span>
		{#if !listing && page.entries.length > 1}
			<nav class="switch p-hstack" aria-label="Canvases">
				{#each page.entries.slice(0, phone ? 2 : 6) as e (e.key)}
					<a class="p-btn ghost sm" class:on={e.key === current} aria-current={e.key === current ? "page" : undefined} href={href(e.key)}>{e.name}</a>
				{/each}
			</nav>
		{/if}
		{#if listing}
			<Button size="sm" variant="ghost" href={href(current)} icon="layout-dashboard">Open canvas</Button>
		{:else}
			<Button size="sm" variant="ghost" href={listHref} icon="list">All canvases</Button>
		{/if}
	</header>

	<div class="body">
		{#if page.error}
			<EmptyState title="The canvas could not be opened" icon="triangle-alert">{page.error}</EmptyState>
		{:else if listing}
			<div class="list"><CanvasesList entries={page.entries} href={entryHref} {current} loading={!page.sheetsLoaded} /></div>
		{:else if page.missing}
			<EmptyState title="No such canvas" icon="layout-dashboard">This project has no canvas “{current}”, or you cannot open it. <a href={href("main")}>Open the main canvas</a>.</EmptyState>
		{:else if page.waiting}
			<EmptyState title="The project's computer is not on" icon="cloud-off">The canvas opens once the runner that keeps this project is back.</EmptyState>
		{:else if page.canvas}
			<WorkspaceCanvas canvas={page.canvas} {phone} {narrow} />
		{:else}
			<div class="wait" aria-busy="true"><Skeleton width="100%" height="100%" /></div>
		{/if}
	</div>
</div>

<!-- The session's confirms (a project's Close and Delete forever, a canvas's Delete), whichever menu asked: one mount per session. -->
{#if page.session}<SessionDialogs session={page.session} />{/if}

<style>
	.canvas-app {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.head {
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
		min-height: 44px;
	}
	.title {
		margin: 0;
		font-size: var(--text-md);
	}
	.grow {
		flex: 1;
	}
	.switch {
		gap: 2px;
		overflow: hidden;
	}
	.switch .on {
		background: var(--sunken);
	}
	.body {
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.list {
		max-width: 720px;
		width: 100%;
		margin: 0 auto;
		padding: 16px;
	}
	.wait {
		flex: 1;
		padding: 16px;
	}
	.phone .switch {
		display: none;
	}
</style>
