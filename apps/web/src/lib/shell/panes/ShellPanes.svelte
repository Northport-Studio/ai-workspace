<script lang="ts">
	/*
	 * The pane area in the shell (F42): each tab is a page of the app by its path. The focused pane's active tab is
	 * the page on screen (the route's own content); picking another tab, or focusing another pane, goes to that
	 * page. A pane that is not focused shows what it holds and comes forward on a click.
	 */
	import type { Snippet } from "svelte";
	import { untrack } from "svelte";
	import { Icon, type IconName } from "@yard/shared/ui";
	import { placeById, placeOfPath } from "#lib/shell/places.ts";
	import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
	import PaneArea from "./PaneArea.svelte";
	import type { PaneState } from "./panes.svelte.ts";

	interface Props {
		org: string;
		pathname: string;
		/** The query of the page, kept so going back to its tab keeps it. */
		search?: string;
		/** The route's content. */
		page: Snippet;
		goto: (href: string) => void;
		/** The shell's pane state (the org layout makes it, kept in localStorage). */
		panes: PaneState;
		/** Where to provide the `pane.*` commands. */
		registry?: CommandRegistry;
	}

	let { org, pathname, search = "", page, goto, panes, registry }: Props = $props();

	const key = $derived(pathname.replace(/\/$/, "") || "/");
	/** The last address of each tab, with its query. */
	const hrefs = new Map<string, string>();

	function describe(path: string): { title: string; icon?: IconName; dirty: boolean } {
		const at = placeOfPath(path, org);
		const place = at ? placeById(at.app) : undefined;
		const rest = path.split("/").filter(Boolean).slice(at && at.scope ? 3 : 2);
		const last = rest.length ? decodeURIComponent(rest[rest.length - 1]!) : null;
		// An object's tab is its key or name; an app's is the app, with its project (Items · SHED).
		const where = at?.scope && at.scope !== "all" ? ` · ${at.scope}` : "";
		const title = last ?? (place ? `${place.label}${where}` : path.split("/").filter(Boolean).pop() || "Home");
		return { title, icon: place?.icon, dirty: false };
	}

	// A new address opens (or shows) its tab in the focused pane.
	$effect(() => {
		const path = key;
		hrefs.set(path, `${path}${search}`);
		untrack(() => panes.open(path, describe(path)));
	});

	// Another tab picked, or another pane focused: go to its page.
	$effect(() => {
		const active = panes.active;
		if (active && active !== untrack(() => key)) goto(hrefs.get(active) ?? active);
	});
</script>

<PaneArea {panes} {registry} class="h-full">
	{#snippet content(tab, pane)}
		{#if tab && tab === key && pane.id === panes.focused}
			{@render page()}
		{:else if tab}
			{@const info = panes.info[tab]}
			<button type="button" class="p-empty h-full w-full cursor-pointer border-0 bg-transparent" onclick={() => (panes.focus(pane.id), panes.select(pane.id, tab))}>
				<span class="p-empty-icon"><Icon name={info?.icon ?? "file"} class="p-i" /></span>
				<span class="p-empty-title">{info?.title ?? tab}</span>
				<span class="p-empty-text">Click to show it here.</span>
			</button>
		{:else}
			<div class="p-empty h-full">
				<span class="p-empty-title">Nothing open</span>
				<span class="p-empty-text">Open a page from the sidebar, or drag a tab here.</span>
			</div>
		{/if}
	{/snippet}
</PaneArea>
