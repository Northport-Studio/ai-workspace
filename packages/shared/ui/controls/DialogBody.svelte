<script lang="ts">
	import type { Snippet } from "svelte";

	import { cx } from "../cx.ts";

	interface Props {
		/** Spacing classes that replace the default gap and padding (each dialog in the design has its own). */
		class?: string;
		children: Snippet;
	}

	let { class: klass = "gap-[12px] py-[10px]", children }: Props = $props();
</script>

<!-- Scrolls when the dialog is taller than the viewport; header and footer stay put. -->
<div class={cx("flex min-h-0 flex-col overflow-y-auto px-[20px]", klass)}>
	{@render children()}
</div>
