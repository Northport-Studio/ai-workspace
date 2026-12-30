<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import ChangedFilesNotice from "./ChangedFilesNotice.svelte";
	import HistoryBars, { type HistoryBar } from "./HistoryBars.svelte";

	interface Props {
		/** What it is, as a word in a tag ("Flow", "Cron") … */
		kind?: string;
		/** … or as a picture, for a row that is a place (a board tab, a project). */
		icon?: IconName;
		name: string;
		/** Where the name leads. Absent: plain text. */
		href?: string;
		/** Under the name: the schedule and environment, or what waits. */
		detail?: string;
		/** A second quiet line under it: "Last ran Monday 08:00, 2 min". */
		note?: string;
		/** Linked files that changed: a chip in the information colour. */
		changed?: number;
		bars?: HistoryBar[];
		status?: { label: string; tone: StatusTone } | null;
		/** At the right end: the row's one or two actions. */
		actions?: Snippet;
		data?: Record<string, string>;
	}

	let { kind, icon, name, href, detail, note, changed = 0, bars = [], status = null, actions, data = {} }: Props = $props();
</script>

<!-- One row of the Monitors list: a monitor with its state, or a place that has monitors waiting with what to do about them. -->
<div class="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 hover:bg-(--hover)" data-monitor-row {...data}>
	{#if kind}<Tag class="min-w-[3.25rem] justify-center">{kind}</Tag>{:else if icon}<Icon name={icon} size={18} class="mx-1 flex-none text-(--text-2)" />{/if}
	<span class="flex min-w-[14ch] flex-1 flex-col gap-0.5">
		{#if href}
			<a {href} class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:underline" title={name} data-monitor-name>{name}</a>
		{:else}
			<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg" title={name} data-monitor-name>{name}</span>
		{/if}
		{#if detail}<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2) sm:truncate" data-monitor-detail>{detail}</span>{/if}
		{#if note}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-monitor-note>{note}</span>{/if}
	</span>
	{#if changed > 0}<ChangedFilesNotice count={changed} />{/if}
	{#if bars.length}<HistoryBars {bars} label="Last runs of {name}" slots={10} height={18} class="max-md:hidden" />{/if}
	{#if status}<span class="flex-none" data-monitor-status={status.label}><Status label={status.label} tone={status.tone} /></span>{/if}
	{#if actions}<span class="flex flex-none items-center gap-2">{@render actions()}</span>{/if}
</div>
