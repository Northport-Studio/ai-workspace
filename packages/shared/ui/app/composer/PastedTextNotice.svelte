<script lang="ts">
	import { cx } from "../../cx.ts";
	import type { PastedNotice } from "./pasted-text.svelte.ts";

	/** The line under a composer after a long paste was attached as a file: how much, and a way to put it back inline. */
	interface Props {
		notice: PastedNotice | null;
		oninsert: () => void;
		class?: string;
	}

	let { notice, oninsert, class: klass = "" }: Props = $props();
</script>

<!-- Always in the page, so screen readers announce the words when they appear. -->
<div class={cx("flex min-h-0 items-center gap-2 text-small text-fg-muted", notice ? klass : "sr-only")} data-pasted-notice={notice ? notice.name : undefined}>
	<span aria-live="polite">{notice ? `Pasted ${notice.chars.toLocaleString("en")} characters as a file.` : ""}</span>
	{#if notice?.canInsert}
		<button type="button" class="rounded-control border-none bg-transparent px-1 text-small font-medium text-fg underline-offset-2 hover:bg-surface-hover hover:underline" data-pasted-insert onclick={oninsert}>Insert as text</button>
	{/if}
</div>
