<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Mono path bar on top, e.g. "/containers/bulk-select/spec.md". */
		path?: string;
		/** Children fill the pane without padding or scrolling (Files and Git tabs lay themselves out). */
		flush?: boolean;
		class?: string;
		children: Snippet;
		/** Sticky bottom area with a fade into the paper (the spec action bar). */
		footer?: Snippet;
	}

	let { path, flush = false, class: klass = "", children, footer }: Props = $props();
</script>

<div class={cx("paper flex min-h-0 min-w-0 flex-col bg-paper text-ink", klass)}>
	{#if path}
		<div class="flex-none truncate border-b border-paper-line px-[14px] py-[8px] font-mono text-[11px] text-ink-5">{path}</div>
	{/if}
	{#if flush}
		<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
	{:else}
		<div class="flex min-h-0 flex-1 flex-col overflow-auto">
			<div class="flex flex-1 flex-col gap-[8px] px-[26px] py-[22px]">{@render children()}</div>
			{#if footer}
				<div class="sticky bottom-0 bg-gradient-to-b from-paper/0 to-paper to-30% px-[16px] pt-[10px] pb-[14px]">{@render footer()}</div>
			{/if}
		</div>
	{/if}
</div>
