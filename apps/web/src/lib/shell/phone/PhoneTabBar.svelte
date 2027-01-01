<script lang="ts">
	/*
	 * The phone's tab bar (F46, O54; Pane's `.p-tabbar`): Home, Inbox, Items, Chat and More. Each tab is at least
	 * 48px tall; the bar sits above the home indicator (the bottom safe area). Stateless.
	 */
	import { Icon } from "@yard/shared/ui";
	import type { PhoneTabLink } from "./phone.svelte.ts";

	interface Props {
		tabs: PhoneTabLink[];
		/** The tab that is current (`more` while a More place is open). */
		current: string | null;
		moreOpen: boolean;
		onmore: () => void;
	}

	let { tabs, current, moreOpen, onmore }: Props = $props();
</script>

<nav class="p-tabbar" aria-label="Apps" data-tap-region="tab bar">
	{#each tabs as tab (tab.id)}
		<a class="p-tabbar-item" href={tab.href} aria-current={tab.id === current ? "page" : undefined}>
			<Icon name={tab.icon} class="p-i" />{tab.label}{#if tab.count}<span class="p-count">{tab.count}</span>{/if}
		</a>
	{/each}
	<button type="button" class={["p-tabbar-item", { "is-current": current === "more" }]} aria-expanded={moreOpen} aria-haspopup="dialog" onclick={onmore}>
		<Icon name="ellipsis" class="p-i" />More
	</button>
</nav>

<style>
	.p-tabbar {
		padding: 6px max(4px, env(safe-area-inset-right, 0px)) max(6px, env(safe-area-inset-bottom, 0px)) max(4px, env(safe-area-inset-left, 0px));
		height: auto;
		min-height: 60px;
		transition:
			margin var(--t) var(--ease),
			transform var(--t) var(--ease);
	}
	.p-tabbar-item {
		min-height: 48px;
		border: 0;
		background: transparent;
		font-family: inherit;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}
</style>
