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
		accent: "bg-hover-3 text-accent-text",
		"accent-solid": "bg-accent text-white",
		"accent-light": "bg-accent-text text-on-light",
		muted: "bg-hover-2 text-fg-3",
		amber: "bg-amber-solid text-on-light",
		"paper-green": "bg-paper-green text-white",
		"paper-amber": "bg-paper-amber text-white",
	};
</script>

<span
	class={cx(
		"inline-flex flex-none items-center whitespace-nowrap rounded-[4px] font-mono font-semibold leading-none",
		size === "xs" ? "px-[5px] py-[2px] text-[9px]" : "px-[6px] py-[3px] text-[9.5px]",
		TONES[tone],
		klass,
	)}
>
	{@render children()}
</span>
