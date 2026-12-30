<script lang="ts">
	/*
	 * A group of a table (`ListTable` with `grouped`): its head (a box that selects the group, the state's icon and word,
	 * how many it holds) over its rows, which are a grid of their own.
	 */
	import type { Snippet } from "svelte";
	import Checkbox from "../Checkbox.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** "Needs you", "Working": the word of the group, in its tone, with its icon. */
		label: string;
		tone?: StatusTone;
		icon?: IconName;
		count: number;
		/** Every row of the group is selected (true), some are ("mixed"), or none. With `oncheck`, the head has a box. */
		checked?: boolean | "mixed";
		oncheck?: () => void;
		children: Snippet;
		data?: Record<string, string | undefined>;
		/** What acts on the whole group, at the right of its head before the count ("Queue all for merge"). */
		action?: Snippet;
	}

	let { label, tone = "neutral", icon, count, checked = false, oncheck, children, data = {}, action }: Props = $props();
</script>

<section class="contents" aria-label={label} {...data}>
	<div class="flex min-h-9 items-center gap-3 border-t border-line bg-(--panel) pr-3 pl-6 text-(length:--text-sm)/(--lh) font-bold max-sm:min-h-11 max-sm:pl-3 sm:pr-10" data-list-group-head>
		{#if oncheck}<span class="-mx-1 flex"><Checkbox checked={checked === true} mixed={checked === "mixed"} label={`Select all ${label}`} onchange={() => oncheck()} /></span>{/if}
		<span class="flex min-w-0 flex-1"><Status variant="plain" {tone} {icon} {label} /></span>
		{#if action}<span class="flex flex-none font-normal">{@render action()}</span>{/if}
		<span class="flex-none font-normal text-(--text-2)">{count}</span>
	</div>
	<div role="grid" aria-multiselectable="true" aria-label={label}>{@render children()}</div>
</section>
