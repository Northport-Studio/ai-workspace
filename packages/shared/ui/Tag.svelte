<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";

	interface Props {
		/** A neutral kind label in sentence case: "Note", "Repository", "File", "Read-only". */
		class?: string;
		children: Snippet;
	}

	let { class: klass = "", children }: Props = $props();
</script>

<span class={cx("inline-flex h-6 flex-none items-center whitespace-nowrap rounded-control border border-line bg-surface px-2 text-small text-fg-muted", klass)}>
	{@render children()}
</span>
