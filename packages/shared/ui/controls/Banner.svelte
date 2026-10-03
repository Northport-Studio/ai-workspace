<script lang="ts" module>
	export type BannerTone = "info" | "amber" | "red";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** `amber` for read-only / unsaved notices, `red` for failures. */
		tone?: BannerTone;
		/** Buttons on the right, e.g. Discard / Sync to workspace. */
		action?: Snippet;
		children: Snippet;
	}

	let { tone = "info", action, children }: Props = $props();

	const TONES: Record<BannerTone, string> = {
		info: "border-accent/35 bg-accent/12 text-accent-text",
		amber: "border-amber-tint/35 bg-amber-tint/12 text-amber",
		red: "border-red-tint/30 bg-red-tint/12 text-red-text",
	};
</script>

<div role={tone === "red" ? "alert" : "status"} class={cx("flex w-full items-center gap-[8px] rounded-[10px] border py-[6px] pl-[12px] pr-[6px] text-[12px] leading-[1.45]", TONES[tone])}>
	<span class="min-w-0 flex-1 py-[4px]">{@render children()}</span>
	{#if action}<div class="flex flex-none items-center gap-[6px]">{@render action()}</div>{/if}
</div>
