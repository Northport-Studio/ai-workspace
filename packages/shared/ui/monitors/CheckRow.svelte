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

	interface Props {
		/** What kind of check it is, as a tag: "Health check", "API flow", "Cron". */
		kind: string;
		name: string;
		/** Where the name leads. Absent: plain text. */
		href?: string;
		/** One line in mono under the name: the request and the schedule ("GET {{env.HOST}}/health, every minute"). */
		line?: string;
		/** Where it came from: a repository, a file, or "Written by hand". `mono` for a file name. */
		source?: { icon: IconName; label: string; mono?: boolean; title?: string } | null;
		/** Linked files that changed: a chip in the information colour. */
		changed?: number;
		/** Its state as a word with its tone: "Passing", "Failing at step 3". */
		status?: { label: string; tone: StatusTone } | null;
		/** The state without its detail ("Failing"), for a test to read. The label when absent. */
		statusKey?: string;
		/** What unfolds under the row (a failing flow's steps). With it the state becomes the button that folds it. */
		details?: Snippet;
		open?: boolean;
		ontoggle?: () => void;
		data?: Record<string, string>;
		/** What it is as a reference: it then drags. */
		ref?: EntityRef;
	}

	let { kind, name, href, line, source = null, changed = 0, status = null, statusKey, details, open = false, ontoggle, data = {}, ref }: Props = $props();
	const uid = $props.id();
</script>

<!--
	One check of the Monitors list: its kind, its name over the request it makes, where it came from and how it does.
	Where the list is narrow (a phone, or a column beside an open chat: under 620px) the kind and the state share the
	first line, and the name and the source follow under them.
-->
<div class={["group relative @container flex min-w-0 flex-col", ref && "cursor-grab"]} data-check-row data-monitor-row {...data} {...ref ? resourceDrag(ref) : {}}>
	<div class="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
		<span class="w-[100px] flex-none @max-[620px]:w-auto"><Tag>{kind}</Tag></span>
		<span class="flex min-w-0 flex-1 flex-col @max-[620px]:order-3 @max-[620px]:basis-full">
			{#if href}
				<a {href} class="min-w-0 truncate text-body font-medium text-fg no-underline hover:underline" title={name} data-monitor-name>{name}</a>
			{:else}
				<span class="min-w-0 truncate text-body font-medium text-fg" title={name} data-monitor-name>{name}</span>
			{/if}
			{#if line}<span class="min-w-0 truncate font-mono text-small text-fg-muted" title={line} data-monitor-detail>{line}</span>{/if}
		</span>
		{#if changed > 0}<span class="flex-none @max-[620px]:order-5"><ChangedFilesNotice count={changed} /></span>{/if}
		{#if source}
			<span class="flex w-[136px] min-w-0 flex-none items-center gap-1.5 text-small text-fg-muted @max-[620px]:order-4 @max-[620px]:w-auto @max-[620px]:flex-1" title={source.title ?? source.label} data-check-source>
				<Icon name={source.icon} size={14} class="flex-none" /><span class={["min-w-0 truncate", source.mono && "font-mono"]}>{source.label}</span>
			</span>
		{/if}
		{#if status}
			<span class="flex min-w-[126px] flex-none justify-end @max-[620px]:order-2 @max-[620px]:ml-auto @max-[620px]:min-w-0" data-monitor-status={statusKey ?? status.label}>
				{#if details}
					<button type="button" class="-mr-1.5 flex min-h-8 items-center gap-1 rounded-control border-none bg-transparent px-1.5 hover:bg-surface-hover" aria-expanded={open} aria-controls={open ? `${uid}-details` : undefined} data-check-toggle onclick={() => ontoggle?.()}>
						<Status label={status.label} tone={status.tone} variant="plain" /><Icon name={open ? "chevron-up" : "chevron-down"} size={14} class="flex-none text-fg-muted" />
					</button>
				{:else}
					<Status label={status.label} tone={status.tone} variant="plain" />
				{/if}
			</span>
		{/if}
	</div>
	{#if details && open}
		<div id="{uid}-details" class="flex min-w-0 flex-col gap-2 border-t border-line bg-bg-subtle px-4 py-3" data-check-details>{@render details()}</div>
	{/if}
{#if ref}<DragHandle />{/if}
</div>
