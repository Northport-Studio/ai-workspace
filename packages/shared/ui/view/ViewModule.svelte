<script lang="ts">
	/**
	 * A view's `module`: one of Yard's own pages (`yard:plan`), loaded only when it is drawn (the host's loader is a
	 * dynamic import) and drawn with the props the host gives it (the view's mod: its key–value cache, its actions).
	 * Stateless: what loads is the host's; this waits for it and draws it, or says it is not there.
	 */
	import type { Component } from "svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import type { ViewModuleRef } from "./host.ts";

	interface Props {
		src: string;
		/** What the host found for `src`, or null when the app has no such module. */
		found: ViewModuleRef | null;
	}

	let { src, found }: Props = $props();

	// One load per module: a new scope does not import it again.
	const loading = $derived(found ? found.load() : null);
</script>

{#if !found || !loading}
	<EmptyState>No module {src} in this app.</EmptyState>
{:else}
	{#await loading}
		<p class="text-small text-fg-muted" aria-busy="true" data-view-module-loading={src}>Loading…</p>
	{:then Page}
		{@const Drawn = Page as Component<Record<string, unknown>>}
		<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view-module={src}><Drawn {...found.props} /></div>
	{:catch err}
		<EmptyState title="This page could not load">{(err as Error)?.message || String(err)}</EmptyState>
	{/await}
{/if}
