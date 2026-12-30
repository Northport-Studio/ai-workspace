<script lang="ts" module>
	/** A label colour, 1 to 8 (`.p-hue<n>`): a project's dot. */
	export type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

	/** One step of the path. */
	export interface Crumb {
		label: string;
		/** A link to that place; the last crumb is the page itself and never a link. */
		href?: string;
		/** A project crumb: its colour dot before the label. */
		hue?: Hue;
	}
</script>

<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";

	/* Pane's `.p-crumbs`: where the page is, the last step in the text colour and marked as the current page. */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children"> {
		items: Crumb[];
		/** The landmark's name. */
		label?: string;
	}

	let { items, label = "Location", class: klass, ...rest }: Props = $props();
</script>

<nav aria-label={label} {...rest} class={["p-crumbs", klass]}>
	{#each items as crumb, i (i)}
		{#if i > 0}<Icon name="chevron-right" class="p-i" />{/if}
		{#if crumb.href && i < items.length - 1}
			<a href={crumb.href} class={{ "p-crumb-proj": !!crumb.hue }}>{#if crumb.hue}<span class="p-pdot p-hue{crumb.hue}" aria-hidden="true"></span><span class="p-ell">{crumb.label}</span>{:else}{crumb.label}{/if}</a>
		{:else}
			<span class={{ "p-crumb-proj": !!crumb.hue }} aria-current={i === items.length - 1 ? "page" : undefined}>{#if crumb.hue}<span class="p-pdot p-hue{crumb.hue}" aria-hidden="true"></span><span class="p-ell">{crumb.label}</span>{:else}{crumb.label}{/if}</span>
		{/if}
	{/each}
</nav>
