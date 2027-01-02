<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { RunState } from "./RunStatus.svelte";

	export interface RunsTableRow {
		id: string;
		/** "#1201": per org. */
		number: number;
		status: RunState;
		title: string;
		/** An agent's run: whose it is (`claude`, `codex`), as its mark before the title; `true` when that is not known. */
		agent?: string | boolean;
		/** What it works for (an item, a doc), as a chip after the title that leads there. */
		about?: { icon: IconName; type: "issue" | "doc"; id?: string | null; title: string; href: string } | null;
		/** The project's key or name. */
		project?: string | null;
		/** Where it ran: `local`, `remote` (a box) or `web`, and the machine's name. */
		ranOn?: { where: "local" | "remote" | "web"; label: string; offline?: boolean } | null;
		/** "10:12 · 4m 12s". */
		started: string;
		/** Extra words for its kind ("41 passed · 2 failed"). */
		detail?: string;
		/** Where its title leads: the run's page, or the chat an agent's run is a turn of. */
		href?: string;
		/** The run's own page, when `href` is somewhere else: its number leads there. */
		runHref?: string;
	}
</script>

<script lang="ts">
	// Recent runs (W41) and the Runs lists (W45): Status, Run (#n, agent mark, title), Project, Ran on, Started · took.
	// `list` draws the same rows as a phone list. A row is a link when it has an `href`; `onselect` is told first.
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { contextMenuAt, type MenuPoint } from "../controls/context-menu.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import type { ContextMenuItem } from "../menus/ContextMenu.svelte";
	import { agentMarkFor } from "../objects/agent-mark.ts";
	import AgentMark from "../objects/AgentMark.svelte";
	import RunStatus from "./RunStatus.svelte";

	interface Props {
		rows: RunsTableRow[];
		layout?: "table" | "list";
		selected?: string | null;
		onselect?: (row: RunsTableRow) => void;
		/** A right-click on a row opens these; without them the browser's own menu opens. */
		menu?: (row: RunsTableRow) => ContextMenuItem[];
		onmenu?: (id: string, row: RunsTableRow) => void;
		/** The words when there is no row. */
		empty?: string;
		/** The table's accessible name. */
		label?: string;
		class?: string;
	}

	let { rows, layout = "table", selected = null, onselect, menu, onmenu, empty = "No runs in this period", label = "Runs", class: klass = "" }: Props = $props();

	let context = $state<{ row: RunsTableRow; el: HTMLElement; point: MenuPoint | null } | null>(null); // ui-state: the row that was right-clicked, and where

	function opens(event: MouseEvent, row: RunsTableRow) {
		const at = menu ? contextMenuAt(event) : null;
		if (at) context = { row, el: event.currentTarget as HTMLElement, point: at.point ?? null };
	}

	const WHERE: Record<"local" | "remote" | "web", IconName> = { local: "laptop", remote: "server", web: "globe" };
</script>

{#snippet where(row: RunsTableRow)}
	{#if row.ranOn}
		<span title={row.ranOn.label} class={cx("p-where max-w-full", row.ranOn.where === "remote" && "remote", row.ranOn.where === "local" && "local", row.ranOn.offline && "off")}><Icon name={WHERE[row.ranOn.where]} class="p-i" /><span class="truncate">{row.ranOn.label}</span></span>
	{:else if layout === "table"}
		<span class="text-(--text-3)" title="Not recorded">—</span>
	{/if}
{/snippet}

{#snippet title(row: RunsTableRow)}
	<span class="y-run-title">
		{#if row.runHref && row.runHref !== row.href}<a href={row.runHref} class="p-num num" aria-label="Run #{row.number}">#{row.number}</a>{:else}<span class="p-num text-(--text-3)">#{row.number}</span>{/if}
		{#if typeof row.agent === "string"}{@const { title: agentName, ...mark } = agentMarkFor(row.agent)}<AgentMark {...mark} size="sm" title={agentName} />{:else if row.agent}<Icon name="bot" class="p-i xs text-(--text-2)" />{/if}
		{#if row.href}<a href={row.href} class="truncate" onclick={() => onselect?.(row)}>{row.title}</a>{:else}<span class="truncate">{row.title}</span>{/if}
		{#if row.about}<a class="p-chip y-run-about" data-type={row.about.type} href={row.about.href} title={row.about.title} data-run-about><Icon name={row.about.icon} class="p-i sm" />{#if row.about.id}<span class="p-chip-id">{row.about.id}</span>{:else}<span class="truncate">{row.about.title}</span>{/if}</a>{/if}
	</span>
{/snippet}

{#if layout === "list" && !rows.length}
	<p class={cx("p-c3 px-3 py-2", klass)}>{empty}</p>
{:else if layout === "list"}
	<div class={cx("p-list", klass)} role="list" aria-label={label}>
		{#each rows as row (row.id)}
			<div class={cx("p-row xtall y-run-row", selected === row.id && "is-selected")} role="listitem" oncontextmenu={(e) => opens(e, row)}>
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
				<tr class:is-selected={selected === row.id || context?.row.id === row.id} data-run={row.number} oncontextmenu={(e) => opens(e, row)}>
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

{#if context && menu}
	{@const row = context.row}
	<Menu anchor={context.el} point={context.point} label="Run #{row.number} actions" class="p-ctx" data={{ "data-run-menu": row.id }} onclose={() => (context = null)}>
		{#each menu(row) as item (item.id)}
			{#if item.separator}<MenuDivider />{:else}
				<MenuItem
					icon={item.icon}
					disabled={item.disabled}
					tone={item.danger ? "danger" : undefined}
					onselect={() => {
						context = null;
						onmenu?.(item.id, row);
					}}>{item.label}</MenuItem
				>
			{/if}
		{/each}
	</Menu>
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
	.y-run-title .num {
		color: var(--text-3);
	}
	.y-run-title .y-run-about {
		flex: none;
		max-width: 180px;
		margin-left: auto;
		overflow: hidden;
	}
	.y-run-title a:hover {
		text-decoration: underline;
	}
</style>
