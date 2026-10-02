<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** `between` puts a secondary action on the left (Share: Copy link … Done). */
		justify?: "end" | "between";
		children: Snippet;
	}

	let { justify = "end", children }: Props = $props();
</script>

<div class={cx("flex flex-none items-center gap-[8px] border-t border-line px-[20px] py-[12px]", justify === "between" ? "justify-between" : "justify-end")}>
	{@render children()}
</div>
