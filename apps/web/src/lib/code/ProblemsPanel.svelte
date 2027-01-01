<script lang="ts">
	/*
	 * The Problems tab of the Code app's bottom panel (plan A20): one row per problem with its severity icon, message
	 * and `file:line:col`; above them, while the project's agent works on failing tests, "Claude is fixing 2 of these in
	 * run #1201" with Open run. Stateless: rows in, the picked one out.
	 */
	import { Button, Icon, type IconName } from "@yard/shared/ui";
	import { problemPlace, type Problem, type ProblemSeverity } from "./problems.svelte.ts";

	interface Props {
		rows: Problem[];
		fixing?: { text: string; href: string | null } | null;
		/** The row picked last (F8 walks from it). */
		active?: string | null;
		onopen: (problem: Problem) => void;
	}

	let { rows, fixing = null, active = null, onopen }: Props = $props();
	const ICON: Record<ProblemSeverity, { icon: IconName; tone: string; label: string }> = {
		error: { icon: "circle-x", tone: "err", label: "Error" },
		warning: { icon: "triangle-alert", tone: "warn", label: "Warning" },
		info: { icon: "info", tone: "note", label: "Note" },
	};
</script>

<div class="problems" data-problems={rows.length}>
	{#if fixing}
		<div class="fixing p-sm" data-problems-fixing>
			<Icon name="bot" size={14} class="p-i" />
			<span class="grow">{fixing.text}</span>
			{#if fixing.href}<Button size="xs" variant="secondary" href={fixing.href}>Open run</Button>{/if}
		</div>
	{/if}
	{#if !rows.length}
		<p class="p-sm p-c3 none">No problems in the open files or the last test runs.</p>
	{:else}
		<ul class="list" role="listbox" aria-label="Problems">
			{#each rows as row (row.id)}
				{@const look = ICON[row.severity]}
				<li role="option" aria-selected={row.id === active}>
					<button type="button" class={["p-row", "row", row.id === active && "is-selected"]} onclick={() => onopen(row)} data-problem={row.source}>
						<span class="sev {look.tone}" title={look.label}><Icon name={look.icon} size={14} class="p-i" /><span class="sr-only">{look.label}</span></span>
						<span class="msg">{row.message}</span>
						<span class="p-mono p-c3 place">{problemPlace(row)}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.problems {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.fixing {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s1) var(--s3);
		background: var(--accent-soft);
		color: var(--accent-text);
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.none {
		margin: 0;
		padding: var(--s2) var(--s3);
	}
	.list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		all: unset;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: var(--s2);
		width: 100%;
		height: var(--row-list);
		padding: 0 var(--s3);
		cursor: default;
	}
	.row:hover {
		background: var(--hover);
	}
	.row.is-selected {
		background: var(--select-soft);
	}
	.row:focus-visible {
		box-shadow: var(--focus);
	}
	.sev {
		display: inline-flex;
		flex: none;
	}
	.sev.err {
		color: var(--danger-text);
	}
	.sev.warn {
		color: var(--warning-text);
	}
	.sev.note {
		color: var(--text-3);
	}
	.msg {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.place {
		flex: none;
		margin-left: auto;
		font-size: var(--text-sm);
	}
</style>
