<script lang="ts">
	import type { Snippet } from "svelte";
	import type { EntityRef } from "../../src/entity/index.ts";
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import ChangedFilesNotice from "./ChangedFilesNotice.svelte";
	import HistoryBars, { type HistoryBar } from "./HistoryBars.svelte";

	interface Props {
		/** What kind of check it is, as a tag beside the name: "Health check", "API flow", "Cron". */
		kind?: string;
		name: string;
		/** Where the name leads. Absent: plain text. */
		href?: string;
		/** One quiet line under the name: the request or the steps, and the schedule ("GET /health, every minute"). */
		line?: string;
		/** Where it came from: a repository, a file, or "Written by hand". `mono` for a file name. */
		source?: { icon: IconName; label: string; mono?: boolean; title?: string } | null;
		/** Linked files that changed: a chip in the information colour. */
		changed?: number;
		/** Its state as a word with its tone: "Passing", "Failing". */
		status?: { label: string; tone: StatusTone } | null;
		/** The state without its detail ("Failing"), for a test to read. The label when absent. */
		statusKey?: string;
		/** The last runs, oldest first, drawn small beside the state. Null: none to draw (a draft). */
		runs?: HistoryBar[] | null;
		/** What the last run said, in a few words: "200 in 84ms", or why it failed in the danger colour. */
		result?: { label: string; tone?: StatusTone } | null;
		/** The row's buttons at the right: "Fix with an agent", "Open", the "More" menu. */
		actions?: Snippet;
		/** What unfolds under the row (a failing flow's steps). With it the state becomes the button that folds it. */
		details?: Snippet;
		open?: boolean;
		ontoggle?: () => void;
		data?: Record<string, string>;
		/** What it is as a reference: it then drags. */
		ref?: EntityRef;
	}

	let { kind, name, href, line, source = null, changed = 0, status = null, statusKey, runs = null, result = null, actions, details, open = false, ontoggle, data = {}, ref }: Props = $props();
	const uid = $props.id();
	const failed = $derived(result?.tone === "danger");
</script>

<!--
	One check of the Monitors list: its name and kind over what it asks and where it came from, its last runs and state, what the last run said and
	its buttons. Where the list is narrow (a phone, or a column beside an open chat: under 760px) they stack: the
	name, the runs with the state, the buttons, and why it fails under them.
-->
<div class={["group relative @container flex min-w-0 flex-col", ref && "cursor-grab"]} data-check-row data-monitor-row {...data} {...ref ? resourceDrag(ref) : {}}>
	<div class="grid min-h-14 min-w-0 grid-cols-[minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2 pl-4 pr-3 @min-[760px]:grid-cols-[minmax(0,1fr)_184px_minmax(0,216px)_248px] @min-[760px]:pl-6">
		<span class="flex min-w-0 flex-col">
			<span class="flex min-w-0 items-center gap-2">
				{#if href}
					<a {href} class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:underline max-sm:whitespace-normal" title={name} data-monitor-name>{name}</a>
				{:else}
					<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg max-sm:whitespace-normal" title={name} data-monitor-name>{name}</span>
				{/if}
				{#if kind}<span class="flex flex-none" data-check-kind-tag={kind}><Tag>{kind}</Tag></span>{/if}
			</span>
			<!-- What it asks and where it came from; where the row is narrow (a phone) the source goes under the line. -->
			<span class="flex min-w-0 items-baseline gap-3 text-(length:--text-sm)/(--lh) text-(--text-2) @max-[759px]:flex-col @max-[759px]:items-start @max-[759px]:gap-0">
				{#if line}<span class="min-w-0 max-w-full flex-[0_1_auto] truncate" title={line} data-monitor-detail>{line}</span>{/if}
				<!-- Where it came from gives way first when the line needs the room. -->
				{#if source}
					<span class="hidden min-w-8 max-w-full flex-[0_100_auto] items-center gap-1.5 @max-[759px]:flex @min-[900px]:flex" title={source.title ?? source.label} data-check-source>
						<Icon name={source.icon} size={14} class="flex-none self-center" /><span class={["min-w-0 truncate", source.mono && "font-mono"]}>{source.label}</span>
					</span>
				{/if}
			</span>
		</span>
		<span class="flex min-w-0 flex-wrap items-center gap-3">
			{#if runs?.length}<HistoryBars variant="mini" bars={runs} label="Last runs" />{/if}
			{#if status}
				<span class="flex min-w-0 flex-none" data-monitor-status={statusKey ?? status.label}>
					{#if details}
						<button type="button" class="-ml-1.5 flex min-h-8 items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1.5 hover:bg-(--hover)" aria-expanded={open} aria-controls={open ? `${uid}-details` : undefined} data-tip={open ? "Hide the steps" : "Show the steps"} data-check-toggle onclick={() => ontoggle?.()}>
							<Status label={status.label} tone={status.tone} variant="plain" /><Icon name={open ? "chevron-up" : "chevron-down"} size={14} class="flex-none text-(--text-2)" />
						</button>
					{:else}
						<Status label={status.label} tone={status.tone} variant="plain" />
					{/if}
				</span>
			{/if}
			{#if changed > 0}<span class="flex-none"><ChangedFilesNotice count={changed} /></span>{/if}
		</span>
		<span class={["min-w-0 truncate text-(length:--text-sm)/(--lh) @max-[759px]:order-last", failed ? "font-medium text-danger-text" : "text-(--text-2)", !failed && "@max-[759px]:hidden"]} title={result?.label} data-check-result>{result?.label ?? ""}</span>
		<span class="flex min-w-0 flex-wrap items-center gap-2 @min-[760px]:justify-end" data-check-actions>{#if actions}{@render actions()}{/if}</span>
	</div>
	{#if details && open}
		<div id="{uid}-details" class="flex min-w-0 flex-col gap-2 border-t border-line bg-(--panel) px-4 py-3 @min-[760px]:pl-6" data-check-details>{@render details()}</div>
	{/if}
{#if ref}<DragHandle />{/if}
</div>
