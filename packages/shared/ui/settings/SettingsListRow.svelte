<script lang="ts">
	import type { Snippet } from "svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		title: string;
		/** A quiet line under the title: "Working · agent running", "closed 2 days ago". */
		meta?: string;
		/** A mono figure before the actions: the size on disk. */
		value?: string;
		/** A request for this row is in flight. */
		busy?: boolean;
		/** In front of the title: a status pill. */
		leading?: Snippet;
		/** Buttons on the right. They wrap under the text on a narrow window. */
		actions?: Snippet;
	}

	let { title, meta, value, busy = false, leading, actions }: Props = $props();
</script>

<!-- A thing a settings tab lists (a project, a closed project) with what can be done to it. -->
<div class="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-panel bg-bg px-[12px] py-[9px]">
	<div class="flex min-w-0 flex-1 basis-[180px] items-center gap-[9px]">
		{#if busy}<Spinner size={10} />{/if}
		{#if leading}{@render leading()}{/if}
		<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
			<span class="truncate text-small text-fg" {title}>{title}</span>
			{#if meta}<span class="truncate text-small text-fg-muted" title={meta}>{meta}</span>{/if}
		</div>
	</div>
	{#if value}<span class="flex-none font-mono text-small tabular-nums text-fg-muted">{value}</span>{/if}
	{#if actions}<div class="flex flex-none items-center gap-[6px]">{@render actions()}</div>{/if}
</div>
