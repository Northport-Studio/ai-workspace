<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One app on the rail. */
	export interface RailItem {
		id: string;
		label: string;
		icon: IconName;
		/** A link to the app; else the button calls `onselect`. */
		href?: string;
		/** A count on its corner (unread). */
		count?: number;
		/** Something new, without a number: a dot on its corner; `danger`, a red one (a run failed). */
		dot?: boolean | "danger";
		/** A line on the rail before it (Pane's `.p-rail-sep`): between the org's apps and the project's. */
		sep?: boolean;
		/** Its shortcut, shown in the tooltip's key chip (`data-tip-kbd`). */
		keys?: string;
		/** A mod's app: the slot it fills and the mod, as `data-slot`/`data-mod` for the inspect layer. */
		slot?: string;
		mod?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import Logo from "../Logo.svelte";

	/*
	 * Pane's app rail (`nav.p-rail`): the Yard mark, one square button per app (the current one raised, with an accent
	 * edge), and `foot` at the bottom (settings, the person). Presentational: the caller says which app is current.
	 * Each button's name is its tooltip (`data-tip`).
	 */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children" | "onselect"> {
		items: RailItem[];
		active?: string;
		/** Where the mark goes; without it the mark is a picture. */
		home?: string;
		/** Under the apps: the foot items (`foot` is drawn after them, an avatar). */
		footItems?: RailItem[];
		foot?: Snippet;
		/** Short windows: tighter buttons. */
		dense?: boolean;
		label?: string;
		onselect?: (id: string) => void;
	}

	let { items, active, home, footItems = [], foot, dense = false, label = "Apps", onselect, class: klass, ...rest }: Props = $props();
</script>

{#snippet badge(item: RailItem)}
	{#if item.dot === "danger"}<span class="p-status danger"></span>{:else if item.count}<span class="p-count">{item.count}</span>{:else if item.dot}<span class="p-status accent"></span>{/if}
{/snippet}

{#snippet link(item: RailItem)}
	{#if item.sep}<span class="p-rail-sep" aria-hidden="true"></span>{/if}
	{#if item.href}
		<a class="p-rail-btn" href={item.href} aria-label={item.label} data-tip={item.label} data-tip-kbd={item.keys} data-slot={item.slot} data-mod={item.mod} aria-current={item.id === active ? "page" : undefined} onclick={() => onselect?.(item.id)}>
			<Icon name={item.icon} class="p-i" />{@render badge(item)}
		</a>
	{:else}
		<button type="button" class="p-rail-btn" aria-label={item.label} data-tip={item.label} data-tip-kbd={item.keys} data-slot={item.slot} data-mod={item.mod} aria-current={item.id === active ? "page" : undefined} onclick={() => onselect?.(item.id)}>
			<Icon name={item.icon} class="p-i" />{@render badge(item)}
		</button>
	{/if}
{/snippet}

<nav {...rest} class={["p-rail", { dense }, klass]} aria-label={label}>
	<span class="mark"><Logo href={home} markOnly size={28} label="Yard home" /></span>
	{#each items as item (item.id)}{@render link(item)}{/each}
	{#if footItems.length || foot}
		<div class="p-rail-foot">
			{#each footItems as item (item.id)}{@render link(item)}{/each}
			{@render foot?.()}
		</div>
	{/if}
</nav>

<style>
	.mark {
		display: grid;
		place-items: center;
		margin-bottom: var(--s2);
	}
	/* Pane's shell column is 48px; outside a shell grid the rail keeps that width itself. */
	.p-rail {
		height: 100%;
		width: 48px;
	}
</style>
