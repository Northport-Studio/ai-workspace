<script lang="ts">
	/**
	 * Where a workspace page goes (plan 17). A page of one of Yard's features is that feature's mod's view: the mod's
	 * `views/page.json` (slot `pane.tab`, id `page`) puts it there, and Yard draws its own page in it. With the mod off
	 * here the view is gone and the slot says the feature is off; turned on again, the page is back at the same URL. A page
	 * of the core, and any page while the mods are still loading, shows as it is.
	 */
	import { FEATURE_DEFS, type FeatureKey } from "@yard/shared/mod";
	import type { Snippet } from "svelte";
	import FeatureOff from "#lib/mods/FeatureOff.svelte";
	import type { RegisteredView } from "./registry.svelte.ts";

	interface Props {
		/** The feature whose page this URL is, or null for the core's. */
		feature: FeatureKey | null;
		/** It is off here. */
		off: boolean;
		/** The mods here were read once (the registry holds what is on). */
		loaded: boolean;
		/** The workspace's base URL. */
		base: string;
		/** The views registered for the `pane.tab` slot. */
		views: RegisteredView[];
		/** The mods on here, by id: a feature whose mod is not among them at all (a build without `mods/`) shows Yard's own page. */
		active: readonly { id: string }[];
		children: Snippet;
	}
	let { feature, off, loaded, base, views, active, children }: Props = $props();

	/** `<mod>/page`, the view the feature's mod declared for its page. */
	const key = $derived(feature ? `${FEATURE_DEFS[feature].mod}/page` : null);
	const view = $derived(key ? (views.find((entry) => entry.key === key) ?? null) : null);
	/** The feature's mod is on here (only then can it lack its page). */
	const modHere = $derived(!!feature && active.some((mod) => mod.id === FEATURE_DEFS[feature].mod));
</script>

{#if feature && off}
	<FeatureOff {feature} {base} />
{:else if feature && loaded && modHere && !view}
	<!-- A copy of the mod that claims the feature but has no page view: the feature is on, its page is not part of it. -->
	<FeatureOff {feature} {base} reason="no-page" />
{:else}
	<!-- One element either way, so the page is not drawn again when the mods arrive. -->
	<div class="contents" data-page-view={view?.key} data-mod={view?.mod}>{@render children()}</div>
{/if}
