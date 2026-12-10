<script lang="ts">
	/**
	 * Where a workspace page goes (plan 17). A page of one of Yard's features is its mod's view: the mod's
	 * `views/page.json` (slot `pane.tab`, id `page`), drawn here like any view. A By Yard mod's body draws Yard's page
	 * as a module (`module: { src: "yard:plan" }`, `#lib/mods/modules.ts`), loaded only now; a copy of the mod may draw
	 * something else in its place. The route itself draws nothing. With the mod off here the view is gone and the slot
	 * says the feature is off; turned on again, the page is back at the same URL. A page of the core shows as it is.
	 *
	 * While the mods are still loading, a feature's page is drawn from the view its By Yard mod ships (the same file the
	 * API reads), so the page does not wait on the list of mods.
	 */
	import { FEATURE_DEFS, type FeatureKey } from "@yard/shared/mod";
	import { normalizeView } from "@yard/shared/view";
	import type { Snippet } from "svelte";
	import FeatureOff from "#lib/mods/FeatureOff.svelte";
	import type { ViewContext } from "./data.svelte.ts";
	import type { RegisteredView, ViewRegistry } from "./registry.svelte.ts";
	import ViewSlot from "./ViewSlot.svelte";

	interface Props {
		/** The feature whose page this URL is, or null for the core's. */
		feature: FeatureKey | null;
		/** It is off here. */
		off: boolean;
		/** The mods here were read once (the registry holds what is on). */
		loaded: boolean;
		/** The workspace's base URL. */
		base: string;
		/** The views the app knows (`viewRegistry`). */
		registry: ViewRegistry;
		workspaceId: string;
		context?: ViewContext;
		/** The mods on here, by id: a feature whose mod is not among them at all (a build without `mods/`) shows the view its By Yard mod ships. */
		active: readonly { id: string }[];
		open: (ref: unknown) => void;
		theme?: "light" | "dark";
		/** The core's page (the route); a feature's route draws nothing. */
		children: Snippet;
	}
	let { feature, off, loaded, base, registry, workspaceId, context = {}, active, open, theme = "light", children }: Props = $props();

	/** `<mod>/page`, the view the feature's mod declared for its page. */
	const key = $derived(feature ? `${FEATURE_DEFS[feature].mod}/page` : null);
	const view = $derived(key ? (registry.forSlot("pane.tab").find((entry) => entry.key === key) ?? null) : null);
	/** The feature's mod is on here (only then can it lack its page). */
	const modHere = $derived(!!feature && active.some((mod) => mod.id === FEATURE_DEFS[feature].mod));
	/** Until the mods are read (or in a build that does not list the feature's mod), the By Yard mod's own page view. */
	const shown = $derived(view ?? (feature && (!loaded || !modHere) ? shippedPage(feature) : null));
</script>

<script lang="ts" module>
	/** The page views the By Yard mods ship (mods/<mod>/views/page.json), read at build time. */
	const SHIPPED = import.meta.glob<unknown>("../../../../../mods/*/views/page.json", { eager: true, import: "default" });

	const shipped = new Map<FeatureKey, RegisteredView | null>();

	function shippedPage(feature: FeatureKey): RegisteredView | null {
		if (shipped.has(feature)) return shipped.get(feature)!;
		const mod = FEATURE_DEFS[feature].mod;
		const raw = Object.entries(SHIPPED).find(([path]) => path.endsWith(`/mods/${mod}/views/page.json`))?.[1];
		let entry: RegisteredView | null = null;
		try {
			if (raw) entry = { key: `${mod}/page`, mod, view: { ...normalizeView(raw), id: `${mod}/page` } };
		} catch {
			// Checked by the shared tests; a broken file draws the "no page" state.
		}
		shipped.set(feature, entry);
		return entry;
	}
</script>

{#if feature && off}
	<FeatureOff {feature} {base} />
{:else if feature && shown}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-page-view={shown.key} data-mod={shown.mod}>
		<ViewSlot {registry} {workspaceId} slot="pane.tab" entries={[shown]} fill {context} {open} {theme} />
	</div>
{:else if feature}
	<!-- A copy of the mod that claims the feature but has no page view: the feature is on, its page is not part of it. -->
	<FeatureOff {feature} {base} reason="no-page" />
{:else}
	<div class="contents">{@render children()}</div>
{/if}
