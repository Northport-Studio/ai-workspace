<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	/** One row of a Home list: what it is, where it stands or what kind it is, who, and when or its one action. */
	export interface HomeListRow {
		key: string;
		/** What it stands for: the row then drags as it (onto a composer, a doc, the sidebar's Pinned). */
		ref?: import("../../src/entity/index.ts").EntityRef;
		/** Its kind's icon; left out on rows that are steps, not things (Start here). */
		icon?: IconName;
		label: string;
		href?: string;
		/** A sentence under the name (the Start here rows). */
		detail?: string;
		/** A short muted line under the name that keeps the row's columns: how an open tab was left ("You selected “…”"). */
		note?: string;
		/** Where it stands, with its icon: "Asks a question". */
		status?: { label: string; tone: StatusTone };
		/** Its kind, muted: "Doc", "Prototype". */
		kind?: string;
		/** Who: an agent ("Claude Code") or a person. */
		who?: string;
		/** When, at the end: "2 min ago". */
		when?: string;
		/** Its one action: "Answer", "Review spec". `primary` for the one main action of the page. */
		action?: { label: string; primary?: boolean; onclick: () => void };
		/** Hooks for tests, on the row. */
		data?: Record<string, string>;
	}
</script>

<script lang="ts">
	/*
	 * A list on Home: Needs you, Recent files, Start here. A panel of 40px rows in four columns (name, state or kind,
	 * who, and the action or when), each name a link with its kind's icon. On a phone a row is its name over its state,
	 * with the action beside them; long names wrap. While it loads, rows keep their height with no spinner.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Button from "../Button.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import { resourceDrag } from "../resource/view.ts";

	interface Props {
		rows: HomeListRow[];
		/** Its name, for the list's landmark. */
		label: string;
		/** Rows of placeholder while it loads. */
		loading?: number;
		/** Said in place of the list when it has no rows. */
		empty?: string;
		onopen?: (row: HomeListRow) => void;
		[attr: `data-${string}`]: unknown;
	}

	let { rows, label, loading = 0, empty, onopen, ...rest }: Props = $props();
	const columns = "md:grid-cols-[minmax(0,1fr)_180px_150px_112px]";
</script>

{#if loading > 0}
	<div class="p-card" role="status" aria-label="Loading {label}" {...rest}>
		{#each { length: loading } as _, index (index)}
			<div class={cx("grid min-h-10 items-center gap-3 px-3 pl-6", columns, index > 0 && "border-t border-line")}>
				<Skeleton width="60%" /><span class="max-md:hidden"><Skeleton width="80%" /></span><span class="max-md:hidden"></span><span class="max-md:hidden"><Skeleton width="60%" /></span>
			</div>
		{/each}
	</div>
{:else if rows.length === 0}
	{#if empty}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" {...rest}>{empty}</p>{/if}
{:else}
	<ul class="m-0 list-none p-card p-0" aria-label={label} {...rest}>
		{#each rows as row, index (row.key)}
			{@const drag = row.ref ? resourceDrag(row.ref, row.label) : { draggable: false }}
			<li
				{...drag}
				{...row.data ?? {}}
				class={cx(
					"group relative grid min-h-10 items-center gap-x-3 px-3 pl-6 text-(length:--text-sm)/(--lh) transition-colors duration-150 hover:bg-(--hover) max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1 max-md:py-2 max-md:pl-3",
					row.detail ? "py-2 md:grid-cols-[minmax(0,1fr)_auto]" : columns,
					index > 0 && "border-t border-line",
					index === 0 && "rounded-t-(--r-3)",
					index === rows.length - 1 && "rounded-b-(--r-3)",
					drag.draggable && "cursor-grab active:cursor-grabbing",
				)}
			>
				{#if drag.draggable}<span class="absolute left-1 top-1/2 flex -translate-y-1/2 text-(--text-2) opacity-0 transition-opacity duration-150 group-hover:opacity-100 max-md:hidden" aria-hidden="true"><Icon name="grip-vertical" size={16} /></span>{/if}
				<span class="flex min-w-0 flex-col gap-0.5 max-md:col-start-1">
					<a
						href={row.href}
						draggable="false"
						class={cx("flex min-w-0 items-center gap-2 text-(length:--text-md)/(--lh) text-fg no-underline", row.detail ? "font-bold" : "min-h-8 font-medium hover:underline")}
						onclick={(event) => {
							if (!onopen || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
							event.preventDefault();
							onopen(row);
						}}
					>
						{#if row.icon}<Icon name={row.icon} size={16} class="flex-none" />{/if}
						<span class="min-w-0 max-md:break-words md:truncate" data-home-list-name>{row.label}</span>
					</a>
					{#if row.detail}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{row.detail}</span>{/if}
					{#if row.note && !row.detail}<span class="-mt-1 min-w-0 truncate pb-1 pl-6 text-(length:--text-sm)/(--lh) text-(--text-2)" title={row.note} data-home-list-note>{row.note}</span>{/if}
					{#if row.status}<span class="md:hidden"><Status label={row.status.label} tone={row.status.tone} variant="plain" /></span>{/if}
				</span>
				{#if !row.detail}
					<span class="min-w-0 truncate max-md:hidden" data-home-list-state>
						{#if row.status}<Status label={row.status.label} tone={row.status.tone} variant="plain" />{:else if row.kind}<span class="text-(--text-2)">{row.kind}</span>{/if}
					</span>
					<span class="min-w-0 truncate text-(--text-2) max-md:hidden">{row.who ?? ""}</span>
				{/if}
				<span class="flex min-w-0 justify-end max-md:col-start-2 max-md:row-span-3 max-md:row-start-1 max-md:self-center">
					{#if row.action}
						<Button size="sm" variant={row.action.primary ? "primary" : "secondary"} class="max-md:min-h-11" onclick={() => row.action!.onclick()}>{row.action.label}</Button>
					{:else if row.when}
						<span class="truncate text-(--text-2)" data-home-note>{row.when}</span>
					{/if}
				</span>
			</li>
		{/each}
	</ul>
{/if}
