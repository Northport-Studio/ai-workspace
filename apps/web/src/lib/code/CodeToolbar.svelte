<script lang="ts">
	/* The bar above the Files and Git views of a workspace: the view tabs, and the view's own controls. */
	import type { Snippet } from "svelte";
	import { ViewTabs } from "@yard/shared/ui";
	import { workspaceTabs } from "#lib/workspace/views.svelte.ts";

	interface Props {
		/** Address of the workspace canvas. */
		canvasHref: string;
		view: "files" | "git";
		/** Controls of the view, after the tabs. */
		children?: Snippet;
	}

	let { canvasHref, view, children }: Props = $props();
</script>

<!-- `--edge-*`: room the workspace frame asks for at the top corners (its "show sidebar" buttons). -->
<div class="flex flex-none flex-wrap items-center gap-[10px] border-b border-line bg-surface-2 py-[10px] pl-[calc(14px+var(--edge-left,0px))] pr-[calc(14px+var(--edge-right,0px))] text-fg" data-view-bar>
	<ViewTabs tabs={workspaceTabs(canvasHref)} value={view} label="Workspace views" />
	{#if children}{@render children()}{/if}
</div>
