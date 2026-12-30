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
		/** A full-width strip under a bar (runner offline, read-only organization): Pane's `.p-banner` as drawn, square corners and a bottom border. */
		strip?: boolean;
		children: Snippet;
		/** `data-*` attributes, for tests. */
		[data: `data-${string}`]: string | undefined;
	}

	let { tone = "info", action, strip = false, children, ...data }: Props = $props();

	/** Yard's tone names on Pane's. */
	const PANE: Record<BannerTone, string> = { info: "", amber: "warning", red: "danger" };
	const ICON: Record<BannerTone, IconName> = { info: "info", amber: "triangle-alert", red: "octagon-alert" };
</script>

<div role={tone === "red" ? "alert" : "status"} class={cx("p-banner", PANE[tone], !strip && "y-banner-box")} {...data}>
	<Icon name={ICON[tone]} class="p-i" />
	<span class="p-banner-text">{@render children()}</span>
	{#if action}<span class="p-banner-actions">{@render action()}</span>{/if}
</div>

<style>
	/* Inside a page or a dialog: a box instead of a strip. */
	.y-banner-box {
		width: 100%;
		border-bottom: 0;
		border-radius: var(--r-3);
	}
	.p-banner {
		flex-wrap: wrap;
	}
	@media (min-width: 768px) {
		.p-banner {
			flex-wrap: nowrap;
		}
	}
</style>
