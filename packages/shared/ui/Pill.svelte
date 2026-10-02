<script lang="ts" module>
	export type PillTone = "green" | "amber" | "accent" | "red" | "muted" | "official";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";

	interface Props {
		/** Status label in mono: online, read-only, DRAFT, WORKING, OFFICIAL. */
		tone?: PillTone;
		/** Fully rounded (container status) or 5px corners (runner state). */
		round?: boolean;
		class?: string;
		children: Snippet;
	}

	let { tone = "muted", round = false, class: klass = "", children }: Props = $props();

	const TONES: Record<PillTone, string> = {
		green: "bg-green-tint/12 text-green",
		amber: "bg-amber-tint/14 text-amber",
		accent: "bg-accent/18 text-accent-text",
		red: "bg-red-tint/12 text-red",
		muted: "bg-hover text-fg-3",
		official: "bg-accent/16 text-accent-text",
	};
</script>

<span
	class={cx(
		"inline-flex flex-none items-center gap-[5px] whitespace-nowrap px-[7px] py-[2px] font-mono text-[10.5px] leading-[1.4]",
		round ? "rounded-full" : "rounded-[5px]",
		TONES[tone],
		klass,
	)}
>
	{@render children()}
</span>
