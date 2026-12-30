<script lang="ts">
	/**
	 * Draws a view (docs/public/mods/views.md): its body, with the data the host loaded in `scope`. The host does the
	 * fetching, the actions and the selection; this only draws and reports back.
	 */
	import type { ViewDef } from "../../src/view/index.ts";
	import EmptyState from "../controls/EmptyState.svelte";
	import ViewNode from "./ViewNode.svelte";
	import type { Scope, ViewHost } from "./host.ts";

	interface Props {
		view: ViewDef;
		scope: Scope;
		host: ViewHost;
		/** Show the view's title above it (a pane, a tab); off where the slot already names it. */
		showTitle?: boolean;
		/** Fill the height it is given (a page); otherwise it is as tall as what it draws. */
		fill?: boolean;
		/** Data still loading: the body waits. */
		loading?: boolean;
		/** What went wrong loading it, in words. */
		error?: string | null;
	}

	let { view, scope, host, showTitle = false, fill = false, loading = false, error = null }: Props = $props();
</script>

<div class={["flex min-w-0 flex-col gap-3", fill && "min-h-0 flex-1"]} data-view={view.id}>
	{#if showTitle}<h2 class="text-h3 font-semibold">{view.title}</h2>{/if}
	{#if error}
		<EmptyState title="This view could not load">{error}</EmptyState>
	{:else if loading}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" aria-busy="true">Loading…</p>
	{:else}
		{#each view.body as node, i (i)}<ViewNode {node} {scope} {host} />{/each}
	{/if}
</div>
