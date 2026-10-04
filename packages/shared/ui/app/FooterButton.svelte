<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		/** Its panel or popover is open. */
		active?: boolean;
		/** `amber` is the unsaved-changes chip. */
		tone?: "default" | "amber";
		/** Leading 7px dot. */
		dot?: "accent" | "green" | "red" | "amber" | "muted";
		onclick: (event: MouseEvent) => void;
	}

	let { label, active = false, tone = "default", dot, onclick }: Props = $props();

	const DOTS = { accent: "bg-accent", green: "bg-green", red: "bg-red", amber: "bg-amber", muted: "bg-fg-7" };
</script>

<button
	type="button"
	{onclick}
	aria-pressed={active}
	class={cx(
		"flex flex-none items-center gap-[7px] whitespace-nowrap rounded-[6px] border-none py-[4px] font-mono text-[11px] transition-colors duration-100",
		dot ? "px-[8px]" : "px-[9px]",
		tone === "amber" ? "bg-amber-tint/12 text-amber hover:bg-amber-tint/18" : active ? "bg-hover text-fg-2" : "bg-transparent text-fg-2 hover:bg-white/4",
	)}
>
	{#if dot}<span class={cx("h-[7px] w-[7px] flex-none rounded-full", DOTS[dot])}></span>{/if}
	{label}
</button>
