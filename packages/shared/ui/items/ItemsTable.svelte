<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One row of the Projects table (W22, spec 2.7): an item with work, as its project (container) has it. */
	export interface ItemsTableRow {
		id: string;
		title: string;
		/** Under the title: the item's key or the project's slug, and the state word. */
		sub?: string;
		/** The agent that works on it ("Claude", "Codex"), when one was ever started. */
		agent?: string | null;
		branches: string[];
		additions: number;
		deletions: number;
		pr?: { number: number; url: string; state: "open" | "closed" | "merged"; draft?: boolean } | null;
		/** The last test run: passing, failing, or still running. */
		checks?: { state: "pass" | "fail" | "running"; label: string } | null;
		/** "3m", "2h", "Mar 4". */
		updated: string;
	}

	export interface ItemsTableGroup {
		id: string;
		label: string;
		icon?: IconName;
		tone?: "ok" | "warn" | "neutral";
		/** A project's key after its name (`SHED`), when the groups are projects (Pane's `.p-pgroup-key`). */
		key?: string;
		rows: ItemsTableRow[];
	}
</script>

<script lang="ts">
	/*
	 * The Projects table (W22): the scope's items that have work, in groups (Needs you, Working, Ready to review, Ready
	 * to ship, Merged, Stopped, Draft), with their agent, branches, diff stat, pull request, checks and when they
	 * changed. Ported from the old Projects page rows (`container/`), on Pane's `.p-table` and `.p-pgroup` heads.
	 * Stateless: a row press calls `onopen`; folding a group is the caller's (`folded`, `onfold`).
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		groups: ItemsTableGroup[];
		/** Group ids drawn folded. */
		folded?: string[];
		selected?: string | null;
		label?: string;
		onopen?: (id: string) => void;
		onfold?: (id: string) => void;
	}

	let { groups, folded = [], selected = null, label = "Projects", onopen, onfold }: Props = $props();

	const PR_ICON = { open: "git-pull-request", closed: "circle-x", merged: "git-merge" } as const;
	const CHECK_ICON = { pass: "circle-check", fail: "circle-x", running: "loader-circle" } as const;
	const CHECK_TONE = { pass: "success", fail: "danger", running: "info" } as const;
</script>

<table class="p-table items-table" aria-label={label} data-items-table>
	<colgroup>
		<col />
		<col style:width="104px" />
		<col style:width="22%" />
		<col style:width="96px" />
		<col style:width="88px" />
		<col style:width="112px" />
		<col style:width="72px" />
	</colgroup>
	<thead>
		<tr>
			<th>Item</th>
			<th>Agent</th>
			<th>Branch</th>
			<th class="r">Diff</th>
			<th>PR</th>
			<th>Checks</th>
			<th class="r">Updated</th>
		</tr>
	</thead>
	<tbody>
		{#each groups as group (group.id)}
			{@const closed = folded.includes(group.id)}
			<tr class="p-tgroup" data-items-group={group.id}>
				<td colspan="7">
					<button type="button" class="p-pgroup head" aria-expanded={!closed} onclick={() => onfold?.(group.id)}>
						<Icon name={closed ? "chevron-right" : "chevron-down"} class="p-i" />
						{#if group.icon}<Icon name={group.icon} class="p-i tone-{group.tone ?? 'neutral'}" />{/if}
						<span>{group.label}</span>
						{#if group.key}<span class="p-pgroup-key p-mono">{group.key}</span>{/if}
						<span class="p-count p-c3 p-num">{group.rows.length}</span>
					</button>
				</td>
			</tr>
			{#if !closed}
				{#each group.rows as row (row.id)}
					<tr class={{ "is-selected": selected === row.id }} data-id={row.id} onclick={() => onopen?.(row.id)}>
						<td>
							<div class="p-cellstack">
								<span>{row.title}</span>
								{#if row.sub}<span>{row.sub}</span>{/if}
							</div>
						</td>
						<td>
							{#if row.agent}<span class="agent"><Icon name="bot" class="p-i" />{row.agent}</span>{:else}<span class="p-c3">None</span>{/if}
						</td>
						<td class="branches">
							{#each row.branches as branch (branch)}<span class="branch p-mono" title={branch}>{branch}</span>{:else}<span class="p-c3">No branch</span>{/each}
						</td>
						<td class="r">
							{#if row.additions || row.deletions}
								<span class="p-diffstat"><span class="add">+{row.additions}</span><span class="del">−{row.deletions}</span></span>
							{:else}<span class="p-c3">None</span>{/if}
						</td>
						<td>
							{#if row.pr}
								<a class="pr" href={row.pr.url} target="_blank" rel="noreferrer" onclick={(e) => e.stopPropagation()}>
									<Icon name={PR_ICON[row.pr.state]} class="p-i" />#{row.pr.number}{#if row.pr.draft}<span class="p-c3">Draft</span>{/if}
								</a>
							{:else}<span class="p-c3">None</span>{/if}
						</td>
						<td>
							{#if row.checks}
								<span class={["p-badge", CHECK_TONE[row.checks.state]]}><Icon name={CHECK_ICON[row.checks.state]} class="p-i{row.checks.state === 'running' ? ' spin' : ''}" />{row.checks.label}</span>
							{:else}<span class="p-c3">None</span>{/if}
						</td>
						<td class="r p-c3 p-num">{row.updated}</td>
					</tr>
				{/each}
			{/if}
		{:else}
			<tr><td colspan="7" class="p-c3 empty">Nothing here has work yet: start an agent on an item and it shows up.</td></tr>
		{/each}
	</tbody>
</table>

<style>
	.items-table {
		width: 100%;
		table-layout: fixed;
	}
	.head {
		width: 100%;
		border: 0;
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
	.tone-warn {
		color: var(--warning-text);
	}
	.tone-ok {
		color: var(--success-text);
	}
	.tone-neutral {
		color: var(--text-3);
	}
	.agent,
	.pr {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.pr {
		color: var(--text-2);
		text-decoration: none;
	}
	.pr:hover {
		color: var(--accent-text);
	}
	.branches {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.branch {
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.branch + .branch::before {
		content: ", ";
		color: var(--text-3);
	}
	.empty {
		padding: var(--s4);
		text-align: center;
	}
</style>
