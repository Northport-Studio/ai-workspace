<script lang="ts">
	/*
	 * A project's report, shown large beside the project: its title, its body with its pictures, and "Open report" on
	 * the project's page. The report is read from the API, so a later report shows in the same block.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { ChatMessage, Icon, Spinner } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"report">;
	}

	let { canvas, block }: Props = $props();

	const view = $derived(canvas.host.report?.(block.containerId, block.title) ?? null);
</script>

<div class="flex h-full min-h-0 flex-col gap-2 overflow-hidden rounded-(--r-3) border border-line bg-(--panel) p-3" data-report-block data-report-state={view?.state ?? "none"}>
	<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<Icon name="file-text" size={14} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">Report{view?.at ? ` · ${relativeTime(view.at)}` : ""}</span>
		{#if view}<a class="flex-none text-accent-text underline underline-offset-2 hover:text-fg" href={view.href} data-report-open>Open report</a>{/if}
	</span>
	<h3 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]">{view?.title ?? block.title}</h3>
	{#if view?.html}
		<div class="min-h-0 flex-1 overflow-auto" data-report-body><ChatMessage role="assistant" html={view.html} /></div>
	{:else if view?.state === "error"}
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">The report cannot be read right now.</p>
	{:else if view?.state === "none"}
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">This project has no report yet.</p>
	{:else}
		<p class="m-0 flex items-center gap-2 text-(length:--text-md)/(--lh) text-(--text-2)" role="status"><Spinner size={14} />Reading the report.</p>
	{/if}
</div>
