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

	const DOTS = { accent: "bg-accent", green: "bg-ok", red: "bg-danger", amber: "bg-warn", muted: "bg-fg-muted" };
</script>

<button
	type="button"
	{onclick}
	aria-pressed={active}
	class={cx(
		"flex flex-none items-center gap-[7px] whitespace-nowrap rounded-control border-none py-[4px] font-mono text-small transition-colors duration-100",
		dot ? "px-[8px]" : "px-[9px]",
		tone === "amber" ? "bg-warn-bg text-warn-text hover:bg-warn-bg" : active ? "bg-surface-hover text-fg" : "bg-transparent text-fg hover:bg-surface-hover",
	)}
>
	{#if dot}<span class={cx("h-[7px] w-[7px] flex-none rounded-full", DOTS[dot])}></span>{/if}
	{label}
</button>
