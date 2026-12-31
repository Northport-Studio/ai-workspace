<script lang="ts" module>
	import type { RunState } from "./RunStatus.svelte";

	export interface RunsTableRow {
		id: string;
		/** "#1201": per org. */
		number: number;
		status: RunState;
		title: string;
		/** An agent's run: the bot mark before the title. */
		agent?: boolean;
		/** The project's key or name. */
		project?: string | null;
		/** Where it ran: `local`, `remote` (a box) or `web`, and the machine's name. */
		ranOn?: { where: "local" | "remote" | "web"; label: string; offline?: boolean } | null;
		/** "10:12 · 4m 12s". */
		started: string;
		/** Extra words for its kind ("41 passed · 2 failed"). */
		detail?: string;
		href?: string;
	}
</script>

<script lang="ts">
	// Recent runs (W41) and the Runs lists (W45): Status, Run (#n, agent mark, title), Project, Ran on, Started · took.
	// `list` draws the same rows as a phone list. A row is a link when it has an `href`; `onselect` is told first.
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import RunStatus from "./RunStatus.svelte";

	interface Props {
		rows: RunsTableRow[];
		layout?: "table" | "list";
		selected?: string | null;
		onselect?: (row: RunsTableRow) => void;
		/** The words when there is no row. */
		empty?: string;
		/** The table's accessible name. */
		label?: string;
		class?: string;
	}

	let { rows, layout = "table", selected = null, onselect, empty = "No runs in this period", label = "Runs", class: klass = "" }: Props = $props();

	const WHERE: Record<"local" | "remote" | "web", IconName> = { local: "laptop", remote: "server", web: "globe" };
</script>

{#snippet where(row: RunsTableRow)}
	{#if row.ranOn}
		<span class={cx("p-where", row.ranOn.where === "remote" && "remote", row.ranOn.where === "local" && "local", row.ranOn.offline && "off")}><Icon name={WHERE[row.ranOn.where]} class="p-i" />{row.ranOn.label}</span>
	{:else if layout === "table"}
		<span class="text-(--text-3)" title="Not recorded">—</span>
	{/if}
{/snippet}

{#snippet title(row: RunsTableRow)}
	<span class="y-run-title">
		<span class="p-num text-(--text-3)">#{row.number}</span>
		{#if row.agent}<Icon name="bot" class="p-i xs text-(--text-2)" />{/if}
		{#if row.href}<a href={row.href} class="truncate" onclick={() => onselect?.(row)}>{row.title}</a>{:else}<span class="truncate">{row.title}</span>{/if}
	</span>
{/snippet}

{#if layout === "list" && !rows.length}
	<p class={cx("p-c3 px-3 py-2", klass)}>{empty}</p>
{:else if layout === "list"}
	<div class={cx("p-list", klass)} role="list" aria-label={label}>
		{#each rows as row (row.id)}
			<div class={cx("p-row xtall y-run-row", selected === row.id && "is-selected")} role="listitem">
				<RunStatus status={row.status} variant="icon" />
				<span class="flex min-w-0 flex-1 flex-col gap-0.5">
					{@render title(row)}
					<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm) text-(--text-3)">
						{#if row.project}<span>{row.project}</span>{/if}
						{@render where(row)}
						<span class="truncate">{row.started}</span>
					</span>
				</span>
			</div>
		{/each}
	</div>
{:else}
	<table class={cx("p-table y-runs", klass)} aria-label={label}>
		<colgroup><col style="width:118px" /><col /><col style="width:110px" /><col style="width:132px" /><col style="width:150px" /></colgroup>
		<thead>
			<tr><th scope="col">Status</th><th scope="col">Run</th><th scope="col">Project</th><th scope="col">Ran on</th><th scope="col">Started · took</th></tr>
		</thead>
		<tbody>
			{#each rows as row (row.id)}
				<tr class:is-selected={selected === row.id} data-run={row.number}>
					<td><RunStatus status={row.status} /></td>
					<td>
						{@render title(row)}
						{#if row.detail}<span class="block truncate text-(length:--text-sm) text-(--text-3)">{row.detail}</span>{/if}
					</td>
					<td class="truncate">{#if row.project}<span class="p-badge outline">{row.project}</span>{/if}</td>
					<td>{@render where(row)}</td>
					<td class="p-num truncate text-(--text-2)">{row.started}</td>
				</tr>
			{:else}
				<tr><td colspan="5" class="text-(--text-3)">{empty}</td></tr>
			{/each}
		</tbody>
	</table>
{/if}

<style>
	.y-run-title {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.y-run-title a {
		color: inherit;
		text-decoration: none;
	}
	.y-run-title a:hover {
		text-decoration: underline;
	}
</style>
