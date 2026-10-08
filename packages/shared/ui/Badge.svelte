<script lang="ts" module>
	export type BadgeTone = "accent" | "accent-solid" | "accent-light" | "muted" | "amber" | "paper-green" | "paper-amber";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";

	interface Props {
		/** Small caps kind label: REPO, CONTAINER, FILE · RO, LOCAL EDIT. */
		tone?: BadgeTone;
		size?: "xs" | "sm";
		class?: string;
		children: Snippet;
	}

	let { tone = "accent", size = "sm", class: klass = "", children }: Props = $props();

	const TONES: Record<BadgeTone, string> = {
		accent: "bg-surface-active text-accent-text",
		"accent-solid": "bg-accent text-accent-contrast",
		"accent-light": "bg-accent-text text-bg",
		muted: "bg-surface-hover text-fg-muted",
		amber: "bg-warn text-bg",
		"paper-green": "bg-ok text-bg",
		"paper-amber": "bg-warn text-bg",
	};
</script>

<span
	class={cx(
		"inline-flex flex-none items-center whitespace-nowrap rounded-control font-mono font-semibold",
		size === "xs" ? "px-[5px] py-[2px] text-small" : "px-[6px] py-[3px] text-small",
		TONES[tone],
		klass,
	)}
>
	{@render children()}
</span>
