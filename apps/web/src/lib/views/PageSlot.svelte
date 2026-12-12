<script lang="ts">
	/**
	 * Where a mod's page goes (plan 17). A mod's page is its view `views/page.json` (slot `pane.tab`, id `page`), and its
	 * addresses come from the mod alone: `/<mod id>`, plus the address of each part of the modules its page draws
	 * (`module: { src: "yard:plan" }` draws `mods/plan/pages/`, so `/plan` and `/calendar`; `#lib/mods/modules.ts`). No
	 * route reserves them: an address the app has no route for comes to the workspace's catch-all, and this slot draws
	 * the page of the mod on here that has it. A copy of a mod under another name, or an imported one, gets its pages the
	 * same way. The app's own routes always come first, so a mod cannot take one of them.
	 *
	 * With no mod on here for the address, but one this build ships for it that is off, the slot says that mod is off
	 * and links to it; turned on again, the page is back at the same URL. While the mods are still loading, the page is
	 * drawn from the view the shipped mod has (the same file the API reads), so it does not wait on the list of mods.
	 */
	import { moduleRefs } from "@yard/shared/view";
	import type { Snippet } from "svelte";
	import { moduleRoutes, matchRoute, routeRank, workspacePath } from "#lib/mods/modules.ts";
	import { MODULES } from "#lib/mods/shipped.ts";
	import FeatureOff from "#lib/mods/FeatureOff.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ViewContext } from "./data.svelte.ts";
	import type { RegisteredView, ViewRegistry } from "./registry.svelte.ts";
	import ViewSlot from "./ViewSlot.svelte";

	interface Props {
		/** The address the person is at. */
		pathname: string;
		/** The app has a route of its own for it (not the catch-all): that route draws it. */
		routed: boolean;
		/** The mods here were read once (the registry holds what is on). */
		loaded: boolean;
		/** The workspace's base URL. */
		base: string;
		/** The views the app knows (`viewRegistry`). */
		registry: ViewRegistry;
		workspaceId: string;
		context?: ViewContext;
		open: (ref: unknown) => void;
		theme?: "light" | "dark";
		/** The workspace, for what a page's frame opens in the app (the picker, the start box, a ticket's doc). */
		session?: WorkspaceSession | null;
		/** The route's page: the app's own, or the catch-all's "no page here". */
		children: Snippet;
	}
	let { pathname, routed, loaded, base, registry, workspaceId, context = {}, open, theme = "light", session = null, children }: Props = $props();

	const path = $derived(routed ? null : workspacePath(pathname));
	/** The page views of the mods on here, by the mods the registry holds. */
	const active = $derived(registry.forSlot("pane.tab").filter((entry) => entry.key === `${entry.mod}/page`));
	const found = $derived(path ? pageAt(active, path) : null);
	/** A mod this build ships has a page here: drawn while the mods load, and named when it is off. */
	const shipped = $derived(path && !found ? pageAt(shippedPages(), path) : null);
	const shown = $derived(found ?? (!loaded ? shipped : null));
</script>

<script lang="ts" module>
	import { normalizeView } from "@yard/shared/view";

	/** The page's addresses: the mod's own, and those of the modules its page draws. */
	export function pageRoutes(entry: RegisteredView): string[] {
		return [`/${entry.mod}`, ...moduleRefs(entry.view.body).flatMap((src) => moduleRoutes(MODULES, src))];
	}

	/** The page whose address `path` is (the most exact address wins; between equals, the first page). */
	export function pageAt(entries: readonly RegisteredView[], path: string): RegisteredView | null {
		let best: { entry: RegisteredView; rank: number } | null = null;
		for (const entry of entries) {
			for (const route of pageRoutes(entry)) {
				if (!matchRoute(route, path)) continue;
				const rank = routeRank(route);
				if (!best || rank > best.rank) best = { entry, rank };
			}
		}
		return best?.entry ?? null;
	}

	/** The page views and names the mods this build ships (mods/<mod>/views/page.json, mods/<mod>/mod.json), by folder. */
	const PAGE_FILES = import.meta.glob<unknown>("../../../../../mods/*/views/page.json", { eager: true, import: "default" });
	const MANIFESTS = import.meta.glob<{ name?: unknown }>("../../../../../mods/*/mod.json", { eager: true, import: "default" });
	const folderOf = (file: string): string | null => /\/mods\/([^/]+)\//.exec(file)?.[1] ?? null;

	let pages: RegisteredView[] | null = null;
	function shippedPages(): RegisteredView[] {
		if (pages) return pages;
		pages = [];
		for (const [file, raw] of Object.entries(PAGE_FILES)) {
			const mod = folderOf(file);
			if (!mod) continue;
			try {
				pages.push({ key: `${mod}/page`, mod, view: { ...normalizeView(raw), id: `${mod}/page` } });
			} catch {
				// Checked by the shared tests; a broken file has no page.
			}
		}
		return pages;
	}

	/** A shipped mod's name (its `mod.json`), or its id. */
	export function shippedName(mod: string): string {
		const name = Object.entries(MANIFESTS).find(([file]) => folderOf(file) === mod)?.[1]?.name;
		return typeof name === "string" && name ? name : mod;
	}
</script>

{#if shown}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-page-view={shown.key} data-mod={shown.mod}>
		<ViewSlot {registry} {workspaceId} slot="pane.tab" entries={[shown]} fill {context} {open} {theme} {session} />
	</div>
{:else if shipped}
	<FeatureOff mod={shipped.mod} name={shippedName(shipped.mod)} {base} />
{:else if path && !loaded}
	<!-- An address no route has, before the mods are read: an imported mod's page may be it. -->
	<div class="flex-1"></div>
{:else}
	<div class="contents">{@render children()}</div>
{/if}
