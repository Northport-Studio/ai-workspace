<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Path bar on top (mono), e.g. "/containers/bulk-select/spec.md". */
		path?: string;
		/** Children fill the pane without padding or scrolling (Files and Git tabs lay themselves out). */
		flush?: boolean;
		class?: string;
		children: Snippet;
		/**
		 * Bottom area below the scrolling body, divided from it by a line (the spec action bar).
		 * It takes at most half the pane and scrolls on its own, so the body always stays readable.
		 */
		footer?: Snippet;
	}

	let { path, flush = false, class: klass = "", children, footer }: Props = $props();
</script>

<div class={cx("paper flex min-h-0 min-w-0 flex-col bg-(--panel) text-fg", klass)}>
	{#if path}
		<div class="flex-none truncate border-b border-line px-3.5 py-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{path}</div>
	{/if}
	{#if flush}
		<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
	{:else}
		<!-- Focusable so the keyboard can scroll it, also when it holds nothing else that takes focus. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="flex min-h-0 flex-1 flex-col overflow-auto" role="region" aria-label={path ?? "Content"} tabindex="0" data-paper-body>
			<div class="flex flex-1 flex-col gap-2 px-6 py-5">{@render children()}</div>
		</div>
		{#if footer}
			<div class="relative flex max-h-[50%] min-h-0 flex-none flex-col border-t border-line" data-paper-footer>
				<div class="min-h-0 overflow-auto bg-(--panel) px-4 pt-2 pb-3.5">{@render footer()}</div>
			</div>
		{/if}
	{/if}
</div>
