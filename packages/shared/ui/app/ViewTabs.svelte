<script lang="ts" module>
	/** One view of a workspace or a project: Canvas, Spec, Files, Git. */
	export interface ViewTab {
		id: string;
		label: string;
		/** Where the view lives: the tab is a link, so the address says which view is open. */
		href?: string;
		/** Shortcut shown in the tooltip, e.g. "1". */
		key?: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		tabs: ViewTab[];
		/** The id of the view on screen. */
		value: string;
		/** Accessible name of the bar. */
		label?: string;
		/** A tab was picked. With `href` the link navigates as well. */
		onselect?: (id: string) => void;
		class?: string;
	}

	let { tabs, value, label = "Views", onselect, class: klass = "" }: Props = $props();

	const ITEM = "flex items-center rounded-control border-none px-[10px] py-[6px] text-small no-underline transition-colors duration-100";
</script>

<!-- The same surface as the cursor picker it sits beside at the top left of the canvas. -->
<nav aria-label={label} class={cx("flex flex-none gap-[2px] rounded-panel border border-line bg-surface p-[3px]", klass)} data-view-tabs>
	{#each tabs as tab (tab.id)}
		{@const current = tab.id === value}
		{@const title = tab.key ? `${tab.label} (${tab.key})` : tab.label}
		{#if tab.href}
			<a href={tab.href} {title} aria-current={current ? "page" : undefined} data-view-tab={tab.id} class={cx(ITEM, current ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:text-fg")} onclick={() => onselect?.(tab.id)}>{tab.label}</a>
		{:else}
			<button type="button" {title} aria-current={current ? "page" : undefined} data-view-tab={tab.id} class={cx(ITEM, current ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:text-fg")} onclick={() => onselect?.(tab.id)}>{tab.label}</button>
		{/if}
	{/each}
</nav>
