<script lang="ts" module>
	export type BannerTone = "info" | "amber" | "red";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** `amber` for read-only / unsaved notices, `red` for failures. */
		tone?: BannerTone;
		/** Buttons on the right, e.g. Discard / Sync to workspace. */
		action?: Snippet;
		children: Snippet;
	}

	let { tone = "info", action, children }: Props = $props();

	const TONES: Record<BannerTone, string> = {
		info: "bg-info-bg text-info-text",
		amber: "bg-warn-bg text-warn-text",
		red: "bg-danger-bg text-danger-text",
	};
	const ICON: Record<BannerTone, IconName> = { info: "info", amber: "alert", red: "x-circle" };
</script>

<div role={tone === "red" ? "alert" : "status"} class={cx("flex w-full items-start gap-2 rounded-panel py-2 pr-2 pl-3 text-body", TONES[tone])}>
	<Icon name={ICON[tone]} size={16} class="mt-1 flex-none" />
	<span class="min-w-0 flex-1 py-0.5">{@render children()}</span>
	{#if action}<div class="flex flex-none items-center gap-1.5 self-center">{@render action()}</div>{/if}
</div>
