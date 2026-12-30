<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** One or two plain sentences under the title. */
		description?: string;
		/** Right of the title: a refresh button, a "measured 3 s ago" note. */
		aside?: Snippet;
		/** `stack`: the heading above the rows. `field`: the heading and its line in a 220px column, the control beside it, a line under the whole; one column on a phone. */
		layout?: "stack" | "field";
		children: Snippet;
		[data: `data-${string}`]: string | undefined;
	}

	let { title, description, aside, layout = "stack", children, ...data }: Props = $props();
</script>

{#if layout === "field"}
	<!-- One setting of a settings dialog: what it is on the left, the control on the right; the last one has no line under it. -->
	<section class="grid min-w-0 grid-cols-1 items-start gap-x-4 gap-y-3 border-b border-line pb-4 last:border-b-0 sm:grid-cols-[220px_minmax(0,1fr)]" {...data}>
		<div class="flex min-w-0 flex-col gap-1">
			<h3 class="m-0 text-(length:--text-md)/(--lh) font-bold text-fg">{title}</h3>
			{#if description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</p>{/if}
			{#if aside}<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{@render aside()}</div>{/if}
		</div>
		<div class="flex min-w-0 flex-col gap-2.5">{@render children()}</div>
	</section>
{:else}
<!-- One group of a settings tab: a small heading, what it is about, then the rows. -->
<section class="flex min-w-0 flex-col gap-2.5" {...data}>
	<div class="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1">
		<div class="flex min-w-0 flex-1 basis-[220px] flex-col gap-1">
			<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">{title}</h3>
			{#if description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</p>{/if}
		</div>
		{#if aside}<div class="flex flex-none items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{@render aside()}</div>{/if}
	</div>
	{@render children()}
</section>
{/if}
