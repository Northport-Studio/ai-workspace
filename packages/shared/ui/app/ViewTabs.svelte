<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One view of a workspace or a project: Board, Files; Spec, Context, Files, Git. */
	export interface ViewTab {
		id: string;
		label: string;
		/** Where the view lives: the tab is a link, so the address says which view is open. */
		href?: string;
		/** Shortcut shown in the tooltip, e.g. "1". */
		key?: string;
		/** What the view holds, after the label: "4 of 9", "#214", "1 running". */
		count?: string;
		/** Drawn before the label; `compact` shows it alone. */
		icon?: IconName;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		tabs: ViewTab[];
		/** The id of the view on screen. */
		value: string;
		/** Accessible name of the bar. */
		label?: string;
		/** A tab was picked. With `href` the link navigates as well. */
		onselect?: (id: string) => void;
		/** Icons only, each label in its tooltip (a phone's toolbar row); `others`: the current tab keeps its label (a crowded row). */
		compact?: boolean | "others";
		class?: string;
	}

	let { tabs, value, label = "Views", onselect, compact = false, class: klass = "" }: Props = $props();

	/** The tab on screen scrolls into view when the strip is narrower than its tabs (a phone). */
	const reveal = (el: HTMLElement) => {
		// The strip only, never the page around it.
		const strip = el.parentElement;
		if (!strip) return;
		const a = el.getBoundingClientRect();
		const b = strip.getBoundingClientRect();
		if (a.left < b.left) strip.scrollLeft += a.left - b.left - 16;
		else if (a.right > b.right) strip.scrollLeft += a.right - b.right + 16;
	};

	const ITEM = "relative flex h-11 flex-none items-center gap-2 border-none bg-transparent text-body font-medium no-underline transition-colors duration-150";
</script>

<!-- One tab style for the app: the current tab has an orange line under it and `aria-current`. -->
<nav aria-label={label} class={cx("flex min-w-0 flex-none gap-1 overflow-x-auto", klass)} data-view-tabs>
	{#each tabs as tab (tab.id)}
		{@const current = tab.id === value}
		{@const iconOnly = !!compact && !!tab.icon && !(compact === "others" && current)}
		{@const title = tab.key ? `${tab.label} (${tab.key})` : iconOnly ? tab.label : undefined}
		{@const cls = cx(ITEM, iconOnly ? "min-w-11 justify-center px-2" : "px-3", current ? cx("font-semibold text-fg after:absolute after:bottom-0 after:h-0.5 after:bg-accent-text", iconOnly ? "after:inset-x-2" : "after:inset-x-3") : "text-fg-muted hover:text-fg")}
		{#snippet inner()}
			{#if tab.icon}<Icon name={tab.icon} size={16} class={cx("flex-none", current ? "text-fg" : "text-fg-muted")} />{/if}
			{#if !iconOnly}{tab.label}{#if tab.count}<span class="text-small font-normal text-fg-muted">{tab.count}</span>{/if}{/if}
		{/snippet}
		{#if tab.href}
			<a href={tab.href} {title} aria-label={iconOnly ? tab.label : undefined} data-tip={iconOnly ? tab.label : undefined} aria-current={current ? "page" : undefined} data-view-tab={tab.id} class={cls} {@attach current ? reveal : undefined} onclick={() => onselect?.(tab.id)}>{@render inner()}</a>
		{:else}
			<button type="button" {title} aria-label={iconOnly ? tab.label : undefined} data-tip={iconOnly ? tab.label : undefined} aria-current={current ? "page" : undefined} data-view-tab={tab.id} class={cls} {@attach current ? reveal : undefined} onclick={() => onselect?.(tab.id)}>{@render inner()}</button>
		{/if}
	{/each}
</nav>
