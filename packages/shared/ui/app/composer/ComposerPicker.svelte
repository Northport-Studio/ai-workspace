<script lang="ts">
	/*
	 * One of the composer's pickers in its bar: what it starts, who works on it, where. A quiet button that names the
	 * choice and opens its menu. On a narrow composer the chevron and the detail (a branch) give way so the three fit
	 * one row; a long name ends in an ellipsis and its tooltip says it whole.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../../cx.ts";
	import Icon from "../../Icon.svelte";
	import type { IconName } from "../../icons.ts";

	interface Props {
		label: string;
		/** Its accessible name when the label alone is not the whole of it: "Repository: atlas main". */
		ariaLabel?: string;
		icon?: IconName;
		/** Instead of `icon`: agent marks. */
		leading?: Snippet;
		/** Said after the label, muted and in mono: the branch. */
		detail?: string;
		/** The detail in mono (a branch); off for words ("with spec"). */
		mono?: boolean;
		/** Its menu is open. */
		open?: boolean;
		disabled?: boolean;
		/** The tooltip. */
		tip?: string;
		/** It gives up width on a narrow composer (a long agent or repository name); a short word (the mode) keeps its own. */
		shrink?: boolean;
		onpick: (anchor: HTMLElement) => void;
		[key: `data-${string}`]: string | boolean | undefined;
	}

	let { label, ariaLabel, icon, leading, detail, mono = true, open = false, disabled = false, tip, shrink = true, onpick, ...data }: Props = $props();
</script>

<button
	type="button"
	{disabled}
	aria-haspopup="menu"
	aria-expanded={open}
	aria-label={ariaLabel}
	data-tip={tip && shrink ? `${tip}: ${label}${detail ? ` ${detail}` : ""}` : tip}
	{...data}
	onclick={(event) => onpick(event.currentTarget)}
	class={cx(
		shrink ? "min-w-0 flex-shrink" : "flex-none",
		"inline-flex h-9 items-center gap-2 rounded-(--r-2) border border-transparent bg-transparent px-2.5 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-50 @max-sm:gap-1.5 @max-sm:px-1.5 max-sm:min-h-11",
		open && "bg-(--press) hover:bg-(--press)",
	)}
>
	{#if leading}{@render leading()}{:else if icon}<Icon name={icon} size={16} class="flex-none" />{/if}
	<span class="min-w-0 truncate text-left leading-5">{label}</span>
	{#if detail}<span class={cx("min-w-0 truncate font-normal text-(--text-2) @max-sm:hidden", mono && "font-mono")} data-composer-picker-detail>{detail}</span>{/if}
	<Icon name="chevron-down" size={14} class="flex-none text-(--text-2) @max-sm:hidden" />
</button>
