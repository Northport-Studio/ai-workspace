<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One tab of the phone's bottom tab bar. */
	export interface PhoneTab {
		value: string;
		label: string;
		icon: IconName;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		title: string;
		/** A second line under the title. */
		sub?: string;
		tabs?: PhoneTab[];
		tab?: string;
		ontab?: (value: string) => void;
		/** Top bar buttons: `leading` before the title, `trailing` after it. */
		leading?: Snippet;
		trailing?: Snippet;
		/**
		 * Pane's push views (`.p-push`): with `detail`, the body is the list (`children`) and the page pushed over it from
		 * the right while `showDetail`; the list moves a little left under it. Reduced motion: no slide.
		 */
		detail?: Snippet;
		showDetail?: boolean;
		children: Snippet;
		class?: string;
	}

	let { title, sub, tabs, tab, ontab, leading, trailing, detail, showDetail = false, children, class: klass = "" }: Props = $props();
</script>

<div class="p-phone {klass}" style:height="100%">
	<div class="p-topbar">
		{@render leading?.()}
		<div class="p-topbar-title">{title}{#if sub}<small>{sub}</small>{/if}</div>
		{@render trailing?.()}
	</div>
	{#if detail}
		<div class={["p-push", { "show-detail": showDetail }]}>
			<div class="p-view list" inert={showDetail}>{@render children()}</div>
			<div class="p-view detail" inert={!showDetail}>{@render detail()}</div>
		</div>
	{:else}
		<div class="p-phone-body">{@render children()}</div>
	{/if}
	{#if tabs}
		<nav class="p-tabbar">
			{#each tabs as t (t.value)}
				<button type="button" class="p-tabbar-item" aria-current={t.value === tab ? "page" : undefined} onclick={() => ontab?.(t.value)}><Icon name={t.icon} class="p-i" /><span>{t.label}</span></button>
			{/each}
		</nav>
	{/if}
</div>

<style>
	.p-view {
		overflow: auto;
	}
	@media (prefers-reduced-motion: reduce) {
		.p-view {
			transition: none;
		}
	}
</style>
