<script lang="ts">
	/**
	 * A view's `module`: one of Yard's own pages (`yard:plan`), loaded only when it is drawn (the host's loader is a
	 * dynamic import) and drawn with the props the host gives it (the view's mod: its key–value cache, its actions).
	 * Stateless: what loads is the host's; this waits for it and draws it, or says it is not there.
	 *
	 * Once drawn, the page stays mounted while it is the same module: the host hands a new reference for it whenever the
	 * view's scope changes (a project made, the session's place), and drawing it again would throw away the page's own
	 * state, an open dialog included. Not an `{#await}`: that block goes back to pending on every new read, even of a
	 * promise that already resolved, and mounts the page anew.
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
	/** The module drawn, with the source it is for: kept while a new read of the same source resolves. */
	let drawn = $state.raw<{ src: string; Page: Component<Record<string, unknown>> } | null>(null); // ui-state: the loaded component, not data
	let failed = $state.raw<{ src: string; message: string } | null>(null); // ui-state: why the load failed, in words
	$effect(() => {
		const promise = loading;
		const at = src;
		if (!promise) return;
		let live = true;
		promise.then(
			(Page) => {
				if (!live) return;
				failed = null;
				// The same page again: nothing changes, so it is not mounted anew.
				if (drawn?.src !== at || drawn.Page !== Page) drawn = { src: at, Page: Page as Component<Record<string, unknown>> };
			},
			(err) => {
				if (live) failed = { src: at, message: (err as Error)?.message || String(err) };
			},
		);
		return () => {
			live = false;
		};
	});
	const current = $derived(drawn && drawn.src === src ? drawn.Page : null);
</script>

{#if !found || !loading}
	<EmptyState>No module {src} in this app.</EmptyState>
{:else if failed && failed.src === src && !current}
	<EmptyState title="This page could not load">{failed.message}</EmptyState>
{:else if current}
	{@const Drawn = current}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view-module={src}><Drawn {...found.props} /></div>
{:else}
	<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" aria-busy="true" data-view-module-loading={src}>Loading…</p>
{/if}
