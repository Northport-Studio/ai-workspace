<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";

	interface Props {
		/** Accessible name; also the tooltip. */
		label: string;
		size?: number;
		active?: boolean;
		disabled?: boolean;
		/** `bare` drops the border (close buttons inside panels). */
		variant?: "outline" | "bare";
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
	}

	let { label, size = 30, active = false, disabled = false, variant = "outline", class: klass = "", onclick, children }: Props = $props();
</script>

<button
	type="button"
	title={label}
	aria-label={label}
	aria-pressed={active || undefined}
	{disabled}
	{onclick}
	style="width:{size}px;height:{size}px"
	class={cx(
		"inline-grid flex-none place-items-center rounded-[7px] font-mono text-[12px] transition-colors duration-100",
		variant === "outline" ? "border border-line-2" : "",
		active ? "bg-hover text-fg" : "text-fg-3 hover:text-fg hover:bg-white/4",
		disabled && "opacity-50",
		klass,
	)}
>
	{@render children()}
</button>
