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
		green: "bg-ok-bg text-ok-text",
		amber: "bg-warn-bg text-warn-text",
		accent: "bg-accent-subtle text-accent-text",
		red: "bg-danger-bg text-danger-text",
		muted: "bg-surface-hover text-fg-muted",
		official: "bg-accent-subtle text-accent-text",
	};
</script>

<span
	class={cx(
		"inline-flex flex-none items-center gap-[5px] whitespace-nowrap px-[7px] py-[2px] font-mono text-small",
		round ? "rounded-full" : "rounded-control",
		TONES[tone],
		klass,
	)}
>
	{@render children()}
</span>
