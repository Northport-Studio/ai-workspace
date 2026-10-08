<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/**
		 * `between` puts a secondary action on the left (Share: Copy link … Done). Either way the primary action
		 * (a verb: "Create", "Delete project") goes last, on the right; footer buttons are `md` or `lg`.
		 */
		justify?: "end" | "between";
		children: Snippet;
	}

	let { justify = "end", children }: Props = $props();
</script>

<div class={cx("flex flex-none flex-wrap items-center gap-2 border-t border-line px-5 py-3", justify === "between" ? "justify-between" : "justify-end")}>
	{@render children()}
</div>
