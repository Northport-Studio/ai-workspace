<script lang="ts">
	import type { HTMLAnchorAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import type { Hue } from "./Breadcrumbs.svelte";

	/*
	 * Pane's `.p-nav-item`: one place in the sidebar. The current place is `aria-current="page"` (soft selection, solid
	 * while the list has focus). A project shows its colour dot instead of an icon. A link when `href` is set, else a
	 * button that calls `onpress`.
	 */
	interface Props extends Omit<HTMLAnchorAttributes, "children"> {
		label: string;
		icon?: IconName;
		/** A count at the end: unread, open items. */
		count?: number | string;
		/** The count is news (unread): drawn in the text colour and bold. */
		strong?: boolean;
		active?: boolean;
		/** A project's colour, 1 to 8, in place of the icon. */
		dot?: Hue;
		/** A status dot (Pane's `p-status`) in place of the icon: a run going, a check failing. */
		status?: "ok" | "warn" | "danger" | "accent" | "run";
		/** Indented one step under the item above. */
		sub?: boolean;
		href?: string;
		/** The design system's state sheets: draw hover without the pointer. */
		show?: "hover";
		onpress?: () => void;
	}

	// Pane's `p-status` tones; a run going pulses.
	const STATUS = { ok: "ok", warn: "warning", danger: "danger", accent: "accent", run: "accent pulse" } as const;

	let { label, icon, count, strong = false, active = false, dot, status, sub = false, href, show, onpress, class: klass, ...rest }: Props = $props();
</script>

{#snippet body()}
	{#if dot}<span class="p-pdot p-hue{dot}" style:margin="0 var(--s0)" aria-hidden="true"></span>{:else if status}<span class={["p-status", STATUS[status]]} style:margin="0 var(--s0)" aria-hidden="true"></span>{:else if icon}<Icon name={icon} class="p-i" />{/if}
	<span class="p-nav-label">{label}</span>
	{#if count !== undefined}<span class={["p-nav-count", { strong }]}>{count}</span>{/if}
{/snippet}

{#if href}
	<a {...rest} {href} class={["p-nav-item", { sub, "is-hover": show === "hover" }, klass]} aria-current={active ? "page" : undefined} onclick={() => onpress?.()}>{@render body()}</a>
{:else}
	<button type="button" class={["p-nav-item", { sub, "is-hover": show === "hover" }, klass]} aria-current={active ? "page" : undefined} onclick={() => onpress?.()}>{@render body()}</button>
{/if}

<style>
	button.p-nav-item {
		width: 100%;
		text-align: start;
	}
</style>
