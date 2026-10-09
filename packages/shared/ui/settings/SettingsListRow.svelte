<script lang="ts">
	import type { Snippet } from "svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		title: string;
		/** A quiet line under the title: "Working, agent running", "Closed 2 days ago". */
		meta?: string;
		/** A figure before the actions: the size on disk. */
		value?: string;
		/** A request for this row is in flight. */
		busy?: boolean;
		/** In front of the title: a `Status`. */
		leading?: Snippet;
		/** Buttons on the right. They wrap under the text on a narrow window. */
		actions?: Snippet;
	}

	let { title, meta, value, busy = false, leading, actions }: Props = $props();
</script>

<!-- A thing a settings tab lists (a project, a closed project) with what can be done to it. -->
<div class="flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-panel bg-bg px-3 py-2">
	<div class="flex min-w-0 flex-1 basis-[180px] items-center gap-2.5">
		{#if busy}<Spinner size={10} />{/if}
		{#if leading}{@render leading()}{/if}
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="truncate text-body text-fg" {title}>{title}</span>
			{#if meta}<span class="truncate text-small text-fg-muted" title={meta}>{meta}</span>{/if}
		</div>
	</div>
	{#if value}<span class="flex-none text-small tabular-nums text-fg-muted">{value}</span>{/if}
	{#if actions}<div class="flex flex-none items-center gap-1.5">{@render actions()}</div>{/if}
</div>
