/*
 * The views a hover preview draws for a mod's entity (`entity.hover`): the org layout hands its view registry to every
 * chip under it, as the root layout does the object cache. None set (the catalog, a test): the preview draws no views.
 */
import { getContext, setContext } from "svelte";
import type { ViewRegistry } from "#lib/views/registry.svelte.ts";

const KEY = Symbol("hover-views");

/** Called by the layout that knows the org's views. */
export function setHoverViews(registry: ViewRegistry): ViewRegistry {
	return setContext(KEY, registry);
}

/** The registry the layout set, if any. */
export function hoverViews(): ViewRegistry | undefined {
	return getContext<ViewRegistry | undefined>(KEY);
}
