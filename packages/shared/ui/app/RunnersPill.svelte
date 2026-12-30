<script lang="ts">
	/*
	 * The Runners pill: in the same place on every page (the top bar's right on organisation pages, the end of the tab
	 * strip in a workspace). It says how many runners are online and how many are not, and opens the Runners panel.
	 * A word with every colour: "5 online", "1 offline".
	 */
	import Dot from "../Dot.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		online: number;
		offline: number;
		/** The panel is open: the pill shows as pressed. */
		open?: boolean;
		/** Where it goes (the panel's address), or `onclick`. */
		href?: string;
		onclick?: () => void;
		/** Only the numbers, for the tab strip. */
		compact?: boolean;
	}

	let { online, offline, open = false, href, onclick, compact = false }: Props = $props();

	const label = $derived(`Computers: ${online} online${offline ? `, ${offline} offline` : ""}`);
	const classes = $derived([
		"inline-flex h-8 flex-none items-center gap-2 whitespace-nowrap rounded-full border px-3 text-(length:--text-sm)/(--lh) font-medium text-fg no-underline transition-colors duration-150 hover:bg-(--hover)",
		open ? "border-(--text-3) bg-(--press)" : "border-line-strong bg-transparent",
	]);
</script>

{#snippet inner()}
	<Icon name="server" size={16} class="flex-none" />
	<span class={compact ? "max-md:hidden" : ""}>Computers</span>
	<span class="inline-flex items-center gap-1 text-ok-text"><Dot tone="ok" />{online}{compact ? "" : " online"}</span>
	{#if offline}<span class="text-warn-text">· {offline}{compact ? "" : " offline"}</span>{/if}
{/snippet}

{#if href}
	<a {href} class={classes} aria-label={label} aria-expanded={open} data-tip={label} data-runners-pill>{@render inner()}</a>
{:else}
	<button type="button" class={classes} aria-label={label} aria-expanded={open} data-tip={label} data-runners-pill {onclick}>{@render inner()}</button>
{/if}
