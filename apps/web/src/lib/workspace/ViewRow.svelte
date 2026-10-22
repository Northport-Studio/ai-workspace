<script lang="ts">
	/*
	 * The toolbar row of a view that is not a canvas (the workspace's Files and Monitors, a project's Spec, Files,
	 * Git…): a project's view tabs at its top left, then the view's own tools. It has the canvas toolbar row's height
	 * and place, so switching between a board and these views moves nothing around it.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		/** The view tabs of a project. A workspace's places are in its sidebar, so its views have none. */
		tabs?: Snippet;
		/** The view's tools, after the tabs. */
		children?: Snippet;
		/** A phone's frame: the row is taller, for fingers. */
		phone?: boolean;
	}

	let { tabs, children, phone = false }: Props = $props();
</script>

<div class={["flex flex-none items-center gap-1 overflow-hidden border-b border-line bg-bg px-2", phone ? "h-14" : "h-12"]} data-view-row>
	{#if tabs}<div class="flex min-w-0 flex-none" data-view-row-tabs>{@render tabs()}</div>{/if}
	{#if children}
		{#if tabs}<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>{/if}
		<div class="flex min-w-0 flex-1 items-center gap-2">{@render children()}</div>
	{/if}
</div>
