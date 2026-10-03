<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** One or two plain sentences under the title. */
		description?: string;
		/** Right of the title: a refresh button, a "measured 3 s ago" note. */
		aside?: Snippet;
		children: Snippet;
	}

	let { title, description, aside, children }: Props = $props();
</script>

<!-- One group of a settings tab: a small heading, what it is about, then the rows. -->
<section class="flex min-w-0 flex-col gap-[10px]">
	<div class="flex min-w-0 flex-wrap items-end gap-x-[12px] gap-y-[4px]">
		<div class="flex min-w-0 flex-1 basis-[220px] flex-col gap-[3px]">
			<h3 class="m-0 text-[13.5px] font-semibold text-fg">{title}</h3>
			{#if description}<p class="m-0 text-[12px] leading-[1.5] text-fg-4">{description}</p>{/if}
		</div>
		{#if aside}<div class="flex flex-none items-center gap-[8px] text-[11.5px] text-fg-5">{@render aside()}</div>{/if}
	</div>
	{@render children()}
</section>
