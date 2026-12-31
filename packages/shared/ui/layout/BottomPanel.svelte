<script lang="ts" module>
	/** One tab of the bottom panel (terminal, output, problems). */
	export interface BottomPanelTab {
		id: string;
		label: string;
		count?: number;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Resize from "./Resize.svelte";

	interface Props {
		/** False collapses it to its tab row. */
		open?: boolean;
		/** The tabs as data, or (older callers) a snippet that draws the header row. */
		tabs?: BottomPanelTab[] | Snippet;
		active?: string;
		/** Height in px. */
		height?: number;
		maximized?: boolean;
		/** Minimum and maximum height for the top edge's resize. */
		min?: number;
		max?: number;
		onSelect?: (id: string) => void;
		onToggle?: () => void;
		/** Given, the top edge is a `Resize` separator. */
		onResize?: (px: number) => void;
		onMaximize?: () => void;
		/** Given, the row ends with a close button. */
		onclose?: () => void;
		/** Buttons at the end of the tab row. */
		actions?: Snippet;
		/** One body per tab (`panel(id)`), or a single body. */
		panel?: Snippet<[string]>;
		children?: Snippet;
	}

	let { open = true, tabs, active, height = 230, maximized = false, min = 120, max = 800, onSelect, onToggle, onResize, onMaximize, onclose, actions, panel, children }: Props = $props();

	const list = $derived(Array.isArray(tabs) ? tabs : []);
	const head = $derived(typeof tabs === "function" ? tabs : undefined);
</script>

<section class="p-bpanel text-(length:--text-md)/(--lh)" class:is-max={maximized} class:is-collapsed={!open} style:height={maximized || !open ? undefined : `${height}px`} data-bottom-panel>
	{#if onResize && open && !maximized}
		<Resize orientation="horizontal" value={height} {min} {max} dir={-1} label="Resize panel" onChange={onResize} />
	{/if}
	<div class="p-tabs">
		{#if list.length}
			<!-- The tabs get their own tablist so the action buttons after them stay outside it (axe aria-required-children). -->
			<div class="contents" role="tablist">
				{#each list as t (t.id)}
					<button type="button" class="p-tab" role="tab" aria-selected={t.id === active} onclick={() => onSelect?.(t.id)}>
						{t.label}{#if t.count}<span class="p-count">{t.count}</span>{/if}
					</button>
				{/each}
			</div>
		{/if}
		{@render head?.()}
		<span class="p-right">
			{@render actions?.()}
			{#if onMaximize}
				<button type="button" class="p-ib sm" aria-label={maximized ? "Restore panel" : "Maximize panel"} onclick={onMaximize}><Icon name={maximized ? "minimize-2" : "maximize-2"} size={14} class="p-i" /></button>
			{/if}
			{#if onToggle}
				<button type="button" class="p-ib sm" aria-label={open ? "Collapse panel" : "Expand panel"} aria-expanded={open} onclick={onToggle}><Icon name={open ? "chevron-down" : "chevron-up"} size={14} class="p-i" /></button>
			{/if}
			{#if onclose}
				<span data-panel-close><button type="button" class="p-ib sm" aria-label="Close panel" onclick={onclose}><Icon name="x" size={14} class="p-i" /></button></span>
			{/if}
		</span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto">
		{#if panel && active}{@render panel(active)}{:else}{@render children?.()}{/if}
	</div>
</section>
