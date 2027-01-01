<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One tab of the right panel (Chat, Info, History). */
	export interface RightPanelTab {
		id: string;
		label: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Resize from "./Resize.svelte";

	interface Props {
		open?: boolean;
		tabs?: RightPanelTab[];
		active?: string;
		/** Width in px. */
		width?: number;
		min?: number;
		max?: number;
		onSelect?: (id: string) => void;
		/** Given, the tab row ends with a close button. */
		onToggle?: () => void;
		/** Given, the left edge is a `Resize` separator. */
		onResize?: (px: number) => void;
		/** Esc inside the panel: the host returns focus to the main area. */
		onEscape?: () => void;
		actions?: Snippet;
		/** One body per tab (`panel(id)`), or a single body. */
		panel?: Snippet<[string]>;
		children?: Snippet;
		label?: string;
	}

	let { open = true, tabs = [], active, width = 340, min = 240, max = 640, onSelect, onToggle, onResize, onEscape, actions, panel, children, label = "Side panel" }: Props = $props();
</script>

<div class="flex min-h-0 flex-none text-(length:--text-md)/(--lh)">
	{#if onResize && open}
		<Resize value={width} {min} {max} dir={-1} label="Resize {label.toLowerCase()}" onChange={onResize} />
	{/if}
	<aside
		class="p-rpanel"
		class:is-collapsed={!open}
		style:--w="{width}px"
		aria-label={label}
		onkeydown={(e) => {
			if (e.key === "Escape" && onEscape) {
				e.stopPropagation();
				onEscape();
			}
		}}
	>
		<!-- A tablist holds only tabs: the bar lays out the tabs and the actions, and the list inside it (no box of its own) is the tablist. -->
		<div class="p-tabs">
			<div class="contents" role="tablist" aria-label={label}>
				{#each tabs as t (t.id)}
					<button type="button" class="p-tab" role="tab" aria-selected={t.id === active} onclick={() => onSelect?.(t.id)}>
						{#if t.icon}<Icon name={t.icon} size={14} class="p-i" />{/if}{t.label}
					</button>
				{/each}
			</div>
			<span class="p-right">
				{@render actions?.()}
				{#if onToggle}
					<button type="button" class="p-ib sm" aria-label="Close {label.toLowerCase()}" onclick={onToggle}><Icon name="x" size={14} class="p-i" /></button>
				{/if}
			</span>
		</div>
		<div class="p-rpanel-body">
			{#if panel && active}{@render panel(active)}{:else}{@render children?.()}{/if}
		</div>
	</aside>
</div>
