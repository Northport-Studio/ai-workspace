<script lang="ts">
	/*
	 * The pane area in the shell (F42): each tab is a page of the app by its path. The focused pane's active tab is
	 * the page on screen (the route's own content); picking another tab, or focusing another pane, goes to that
	 * page. A pane that is not focused shows what it holds and comes forward on a click.
	 */
	import type { Snippet } from "svelte";
	import { untrack } from "svelte";
	import { Icon, type IconName } from "@yard/shared/ui";
	import { pageOfPath, placeById, placeOfPath } from "#lib/shell/places.ts";
	import { sectionById } from "#lib/settings/registry.ts";
	import { objectAddressOf } from "#lib/shell/chip/objects.ts";
	import { parseFilesPath, SIDE_TITLES } from "#lib/files/listing.ts";
	import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
	import PaneArea from "./PaneArea.svelte";
	import { LOADING_TITLE, tabSearch, type PaneState } from "./panes.svelte.ts";

	interface Props {
		org: string;
		pathname: string;
		/** The query of the page, kept so going back to its tab keeps it. */
		search?: string;
		/** The route's content. */
		page: Snippet;
		goto: (href: string) => Promise<void>;
		/** Where closing the last tab goes. */
		home: string;
		/** The shell's pane state (the org layout makes it, kept in localStorage). */
		panes: PaneState;
		/** Where to provide the `pane.*` commands. */
		registry?: CommandRegistry;
		/**
		 * The object registry, by an object's address (`SHED-41`, `doc:doc_…`): what it is now, `loading` until the
		 * answer comes. A tab of one object is named by its title from here, not by the id in its path.
		 */
		lookup?: (address: string) => { state: string; object: { title: string | null } | null };
		/** Forgets an address's answer, so `lookup` asks again: an object just made may not be in the registry yet. */
		relook?: (address: string) => void;
		/** The shell's actions, in the strip's top right corner. */
		corner?: Snippet;
	}

	let { org, pathname, search = "", page, goto, home, panes, registry, lookup, relook, corner }: Props = $props();

	const key = $derived(pathname.replace(/\/$/, "") || "/");
	/** The last address of each tab, with its query. */
	const hrefs = new Map<string, string>();
	const RELOOK_TRIES = 3;
	const RELOOK_MS = 1500;

	function restOf(path: string, at: ReturnType<typeof placeOfPath>): string[] {
		return path.split("/").filter(Boolean).slice(at && at.scope ? 3 : 2);
	}

	/** The registry address of the one object a tab shows, or null. */
	function addressOf(path: string): string | null {
		const at = placeOfPath(path, org);
		if (!at) return null;
		try {
			return objectAddressOf(at.app, restOf(path, at).map(decodeURIComponent));
		} catch {
			return null;
		}
	}

	function describe(path: string): { title: string; icon?: IconName; dirty: boolean; loading?: boolean } {
		const at = placeOfPath(path, org);
		const place = at ? placeById(at.app) : undefined;
		const page = place ? null : pageOfPath(path, org);
		// Settings, Mods, Pinned, History: the page's name (a settings tab is its section's), never a raw segment.
		if (page) {
			const where = page.scope && page.scope !== "all" ? ` · ${page.scope}` : "";
			const section = page.id === "settings" && page.rest[0] ? sectionById(decodeURIComponent(page.rest[0]), page.scope ? "project" : "org-page") : undefined;
			return { title: `${section?.title ?? page.label}${where}`, icon: section?.icon ?? page.icon, dirty: false };
		}
		const rest = restOf(path, at);
		const last = rest.length ? decodeURIComponent(rest[rest.length - 1]!) : null;
		// An object's tab is its key or name; an app's is the app, with its project (Items · SHED).
		const where = at?.scope && at.scope !== "all" ? ` · ${at.scope}` : "";
		// Docs' research library and its example viewer are pages of the app, not docs.
		const research = at?.app === "docs" && rest[0] === "research" ? (rest.length > 1 ? "Example" : `Research${where}`) : null;
		// Files' own pages (`~items`, `~trash`) are named as its sidebar names them.
		const files = at?.app === "files" && rest.length === 1 ? parseFilesPath(last ?? "").view : "folder";
		const named = research ?? (files !== "folder" ? `${SIDE_TITLES[files]}${where}` : null) ?? (last === "new" && place ? `New · ${place.label}` : last);
		const view = rest.length === 1 ? place?.views?.find((v) => v.path === rest[0]) : undefined;
		if (view) return { title: `${view.label}${where}`, icon: view.icon ?? place?.icon, dirty: false };
		const fallback = path.split("/").filter(Boolean).pop();
		const title = named ?? (place ? `${place.label}${where}` : fallback ? fallback[0]!.toUpperCase() + fallback.slice(1) : "Home");
		return { title, icon: place?.icon, dirty: false, loading: !!lookup && !!addressOf(path) };
	}

	const show = (path: string) => panes.navigate(path, panes.info[path] ?? describe(path));

	// A new address shows in the focused pane's current tab; one already open keeps its tab and its title.
	$effect(() => {
		const path = key;
		hrefs.set(path, `${path}${tabSearch(search)}`);
		untrack(() => show(path));
	});

	/** How often each address was asked again after a `missing` answer, and the timers that will. */
	const relooked = new Map<string, number>();
	const relookTimers = new Set<ReturnType<typeof setTimeout>>();
	$effect(() => () => relookTimers.forEach(clearTimeout));

	// Each tab of one object takes the object's title from the registry; until it comes, a tab that has no title yet
	// shows that it is loading. Gone or not visible: the tab keeps the name from its path. A `missing` answer is asked
	// again a few times, a little later each time: a doc made a moment ago reaches the registry a moment later.
	$effect(() => {
		if (!lookup) return;
		for (const [tab, info] of Object.entries(panes.info)) {
			const address = addressOf(tab);
			if (!address) continue;
			const entry = lookup(address);
			const tries = relooked.get(address) ?? 0;
			if (entry.state === "missing" && relook && tries < RELOOK_TRIES) {
				relooked.set(address, tries + 1);
				const timer = setTimeout(() => {
					relookTimers.delete(timer);
					relook(address);
				}, RELOOK_MS * (tries + 1));
				relookTimers.add(timer);
			}
			const title = entry.state === "ok" ? entry.object?.title?.trim() || null : null;
			const loading = entry.state === "loading" && info.title === untrack(() => describe(tab)).title;
			if ((title && title !== info.title) || !!info.loading !== loading) untrack(() => panes.describe(tab, { ...(title ? { title } : {}), loading }));
		}
	});

	// Another tab picked, or another pane focused: go to its page.
	$effect(() => {
		const active = panes.active;
		if (!active || active === untrack(() => key)) return;
		// Not gone there after all (unsaved changes kept the page): the strip shows the page that stayed.
		const settle = () => {
			if (panes.active === active && key !== active) show(key);
		};
		goto(hrefs.get(active) ?? active).then(settle, settle);
	});

	// The last tab closed: Home, as a pane with nothing in it has no way back to the page it just closed.
	$effect(() => {
		if (panes.active || panes.panes.length > 1) return;
		const settle = () => {
			if (!panes.active) show(key);
		};
		untrack(() => void goto(home).then(settle, settle));
	});
</script>

<PaneArea {panes} {registry} {corner} class="h-full">
	{#snippet content(tab, pane)}
		<!-- The page is the focused pane's, whatever its tab says: the tab follows the address a moment later, and a page
		     taken away for that moment would be built again from nothing (its lists read again, its scroll lost). -->
		{#if tab && pane.id === panes.focused}
			{@render page()}
		{:else if tab}
			{@const info = panes.info[tab]}
			<button type="button" class="p-empty h-full w-full cursor-pointer border-0 bg-transparent" onclick={() => (panes.focus(pane.id), panes.select(pane.id, tab))}>
				<span class="p-empty-icon"><Icon name={info?.icon ?? "file"} class="p-i" /></span>
				<span class="p-empty-title">{info?.loading ? LOADING_TITLE : (info?.title ?? tab)}</span>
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
