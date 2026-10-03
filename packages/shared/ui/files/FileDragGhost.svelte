<script lang="ts">
	/* A file row being dragged: a chip under the pointer that says what letting go does. It never takes the pointer. */
	import Icon from "../Icon.svelte";
	import { portal } from "../anchor.ts";
	import { cx } from "../cx.ts";

	interface Props {
		/** Pointer position, in client px. */
		x: number;
		y: number;
		name: string;
		/** Over somewhere it can be dropped (a canvas). */
		over?: boolean;
		/** What letting go here does, e.g. `Release to add it to the canvas`. */
		hint: string;
		/** `blocked`: over a canvas that cannot take it (read-only). */
		tone?: "default" | "blocked";
		/** Drawn where it is in the page instead of over everything at the pointer (the design system page). */
		inline?: boolean;
	}

	let { x, y, name, over = false, hint, tone = "default", inline = false }: Props = $props();

	const lift = (node: HTMLElement) => (inline ? {} : portal(node));
</script>

<div
	use:lift
	data-file-drag-ghost
	data-over={over ? "true" : "false"}
	class={cx(
		"pointer-events-none flex max-w-[260px] items-center gap-[8px] rounded-[9px] border px-[10px] py-[7px] leading-[normal] shadow-toolbar transition-colors duration-100",
		over && tone === "default" ? "border-accent bg-[color-mix(in_srgb,var(--color-accent)_18%,var(--color-surface-3))]" : "border-line-strong bg-surface-3",
		tone === "blocked" && "opacity-80",
	)}
	class:ghost-float={!inline}
	style={inline ? undefined : `transform:translate(${x + 14}px,${y + 12}px)`}
	role="status"
	aria-live="polite"
>
	<span class={cx("flex-none", over && tone === "default" ? "text-accent-text" : "text-fg-4")}><Icon name="file" size={14} /></span>
	<span class="flex min-w-0 flex-col gap-[2px]">
		<span class="truncate font-mono text-[12px] text-fg">{name}</span>
		<span class={cx("truncate text-[10.5px]", tone === "blocked" ? "text-red-text" : over ? "text-accent-text" : "text-fg-4")}>{hint}</span>
	</span>
</div>

<style>
	.ghost-float {
		position: fixed;
		left: 0;
		top: 0;
		z-index: 80;
	}
</style>
