<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One tab of a TabBar. */
	export interface TabBarItem {
		value: string;
		label: string;
		icon?: IconName;
		/** A count after the label. */
		count?: number | string;
		disabled?: boolean;
		/** The id of the panel it shows (`aria-controls`). */
		controls?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import { focusTabAt, tabIndexFor } from "./keys.ts";

	/*
	 * Pane's Tabs (`.p-tabs > .p-tab`): a page's or panel's sections, the chosen one underlined in the accent. The
	 * tablist pattern: one Tab stop, the arrows move and choose (wrapping, over disabled tabs), Home and End the ends.
	 * `Tabs` (resource/Tabs.svelte) is the app's tab strip; this is the plain primitive.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onchange" | "onkeydown"> {
		items: TabBarItem[];
		value: string;
		/** The list's accessible name. */
		label?: string;
		onchange?: (value: string) => void;
		/** After the tabs, pushed to the end (`.p-right`): a panel's actions. */
		trailing?: Snippet;
	}

	let { items, value, label, onchange, trailing, class: klass, ...rest }: Props = $props();

	function onkeydown(event: KeyboardEvent) {
		const at = items.findIndex((t) => t.value === value);
		const i = tabIndexFor(event, at, items.length, (n) => !!items[n]?.disabled);
		if (i < 0) return;
		event.preventDefault();
		onchange?.(items[i]!.value);
		focusTabAt(event.currentTarget as Element, i);
	}
</script>

<div {...rest} class={["p-tabs", klass]} role="tablist" aria-label={label} tabindex="-1" {onkeydown}>
	{#each items as tab (tab.value)}
		<button
			type="button"
			class="p-tab"
			role="tab"
			aria-selected={tab.value === value}
			aria-disabled={tab.disabled || undefined}
			aria-controls={tab.controls}
			tabindex={tab.value === value ? 0 : -1}
			onclick={() => !tab.disabled && onchange?.(tab.value)}
		>
			{#if tab.icon}<Icon name={tab.icon} class="p-i" />{/if}{tab.label}
			{#if tab.count !== undefined}<span class="p-count">{tab.count}</span>{/if}
		</button>
	{/each}
	{#if trailing}<span class="p-right">{@render trailing()}</span>{/if}
</div>

<style>
	.p-right {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: var(--s0);
		align-self: center;
	}
</style>
