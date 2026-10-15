<script lang="ts" module>
	/** Which copy of a sample is being rendered: the light one is live, the dark one is a quiet duplicate. */
	export type DemoTheme = "light" | "dark";
</script>

<script lang="ts">
	import { getContext, type Snippet } from "svelte";
	import { VIEW_KEY, type CatalogView } from "./view.ts";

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

	/** The viewer says which component is picked and which theme to show; outside it every demo shows both copies. */
	const view = getContext<CatalogView | undefined>(VIEW_KEY);
	const visible = $derived(!view?.focus || view.focus === name);
	const theme = $derived(view?.theme ?? "both");

	const SURFACES = {
		dark: "bg-surface",
		deep: "bg-bg",
		paper: "bg-surface paper",
		canvas: "bg-bg canvas-dots",
	};
	const box = $derived(`flex gap-3 overflow-x-auto rounded-panel border border-line p-4 text-fg ${SURFACES[surface]} ${column ? "flex-col items-stretch" : "flex-wrap items-center"}`);
</script>

{#if visible}
	<section id={name} class="flex min-w-0 scroll-mt-5 flex-col gap-2">
		<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<h3 class="m-0 text-body font-semibold text-fg">{name}</h3>
			{#if note}<span class="text-small text-fg-muted">{note}</span>{/if}
		</div>
		<div class="grid min-w-0 grid-cols-1 gap-3 {theme === 'both' ? 'xl:grid-cols-2' : ''}">
			{#if theme !== "dark"}
				<div class="flex min-w-0 flex-col gap-1">
					{#if theme === "both"}<span class="text-small text-fg-muted">Light</span>{/if}
					<div class="theme-light min-w-0 {box}" data-component={name} data-theme-copy="light">
						{@render children("light")}
					</div>
				</div>
			{/if}
			{#if theme !== "light"}
				<div class="flex min-w-0 flex-col gap-1">
					{#if theme === "both"}<span class="text-small text-fg-muted" aria-hidden="true">Dark</span>{/if}
					<!-- The dark copy beside a light one is a quiet duplicate; alone it is the live one. -->
					<div class="theme-dark min-w-0 {box}" data-theme-copy="dark" inert={theme === "both"} aria-hidden={theme === "both" ? "true" : undefined}>
						{@render children(theme === "both" ? "dark" : "light")}
					</div>
				</div>
			{/if}
		</div>
	</section>
{/if}
