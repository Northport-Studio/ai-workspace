<script lang="ts">
	/* The bar above the Files and Git views of a workspace: back to the canvas, the view switch, and the view's own controls. */
	import type { Snippet } from "svelte";
	import { Segmented } from "@yard/shared/ui";

	interface Props {
		/** Address of the workspace canvas. */
		canvasHref: string;
		view: "files" | "git";
		onview: (view: "files" | "git") => void;
		/** Controls of the view, after the switch. */
		children?: Snippet;
	}

	let { canvasHref, view, onview, children }: Props = $props();
</script>

<!-- `--edge-*`: room the workspace frame asks for at the top corners (its "show sidebar" buttons). -->
<div class="flex flex-none flex-wrap items-center gap-[10px] border-b border-line bg-surface-2 py-[10px] pl-[calc(14px+var(--edge-left,0px))] pr-[calc(14px+var(--edge-right,0px))] text-fg">
	<a href={canvasHref} class="flex-none rounded-[7px] border border-line-2 bg-transparent px-[10px] py-[6px] text-[12px] text-fg-2 transition-colors duration-100 hover:bg-white/4 hover:text-fg">← Canvas</a>
	<Segmented
		label="Code views"
		value={view}
		items={[
			{ value: "files", label: "Files" },
			{ value: "git", label: "Git" },
		]}
		onchange={(value) => onview(value as "files" | "git")}
	/>
	{#if children}{@render children()}{/if}
</div>
