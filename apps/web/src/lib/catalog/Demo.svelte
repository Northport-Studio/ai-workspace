<script lang="ts" module>
	/** Which copy of a sample is being rendered: the light one is live, the dark one is a quiet duplicate. */
	export type DemoTheme = "light" | "dark";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Component name as exported from the shared UI package. */
		name: string;
		note?: string;
		/** Surface the demo sits on. */
		surface?: "dark" | "deep" | "paper" | "canvas";
		/** Stack demo items vertically instead of wrapping in a row. */
		column?: boolean;
		/**
		 * Rendered twice: in a light and a dark theme. The dark copy is `inert` and hidden from assistive tech;
		 * a sample that opens overlays or registers anything global renders that part only when `theme` is "light".
		 */
		children: Snippet<[DemoTheme]>;
	}

	let { name, note, surface = "dark", column = false, children }: Props = $props();

	const SURFACES = {
		dark: "bg-surface",
		deep: "bg-bg",
		paper: "bg-surface paper",
		canvas: "bg-bg canvas-dots",
	};
	const box = $derived(`flex gap-3 overflow-x-auto rounded-panel border border-line p-4 text-fg ${SURFACES[surface]} ${column ? "flex-col items-stretch" : "flex-wrap items-center"}`);
</script>

<section id={name} class="flex min-w-0 scroll-mt-5 flex-col gap-2">
	<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
		<h3 class="m-0 text-body font-semibold text-fg">{name}</h3>
		{#if note}<span class="text-small text-fg-muted">{note}</span>{/if}
	</div>
	<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
		<div class="flex min-w-0 flex-col gap-1">
			<span class="text-small text-fg-muted">Light</span>
			<div class="theme-light min-w-0 {box}" data-component={name} data-theme-copy="light">
				{@render children("light")}
			</div>
		</div>
		<div class="flex min-w-0 flex-col gap-1">
			<span class="text-small text-fg-muted" aria-hidden="true">Dark</span>
			<div class="theme-dark min-w-0 {box}" data-theme-copy="dark" inert aria-hidden="true">
				{@render children("dark")}
			</div>
		</div>
	</div>
</section>
