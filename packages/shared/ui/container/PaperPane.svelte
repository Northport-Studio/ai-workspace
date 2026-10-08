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
		/**
		 * Bottom area below the scrolling body, with a fade into the paper (the spec action bar).
		 * It takes at most half the pane and scrolls on its own, so the body always stays readable.
		 */
		footer?: Snippet;
	}

	let { path, flush = false, class: klass = "", children, footer }: Props = $props();
</script>

<div class={cx("paper flex min-h-0 min-w-0 flex-col bg-surface text-fg", klass)}>
	{#if path}
		<div class="flex-none truncate border-b border-line px-[14px] py-[8px] font-mono text-small text-fg-muted">{path}</div>
	{/if}
	{#if flush}
		<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
	{:else}
		<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-paper-body>
			<div class="flex flex-1 flex-col gap-[8px] px-[26px] py-[22px]">{@render children()}</div>
		</div>
		{#if footer}
			<div class="relative flex max-h-[50%] min-h-0 flex-none flex-col" data-paper-footer>
				<div class="pointer-events-none absolute inset-x-0 -top-[18px] h-[18px] bg-gradient-to-b from-surface to-surface" aria-hidden="true"></div>
				<div class="min-h-0 overflow-auto bg-surface px-[16px] pt-[4px] pb-[14px]">{@render footer()}</div>
			</div>
		{/if}
	{/if}
</div>
