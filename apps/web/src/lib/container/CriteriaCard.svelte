<script lang="ts">
	/*
	 * The Criteria card of a project's page, beside Progress and built like it: how many of the spec's acceptance
	 * criteria are met (the same bar as the plan's), the last check the agent ran, then each criterion with its state,
	 * the agent's reason for an open one and the commits a met one was verified on, folded to the open ones.
	 * Read from the spec's text when it is open (`criteria` and `outline` from the page), else from what the project reports.
	 */
	import { Icon, PageCard, PlanBar } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { criteriaRows, criteriaWindow, type CriterionRow, type SpecOutline } from "./project-page.ts";

	interface Props {
		container: ContainerDto;
		/** Met and total right now: the open spec's, else the project's. */
		criteria: { done: number; total: number };
		/** The spec's checklist, empty until it has been read. */
		outline: SpecOutline["criteria"];
		/** "Open the spec". */
		onspec: () => void;
	}

	let { container, criteria, outline, onspec }: Props = $props();

	const rows = $derived(criteriaRows(outline, container.criteria));
	let all = $state(false);
	const shown = $derived(all ? { rows, more: 0 } : criteriaWindow(rows));
	const check = $derived(container.criteria.lastCheck);
	const commits = (shas: Record<string, string>) => Object.entries(shas).map(([repo, sha]) => `${repo} ${sha.slice(0, 7)}`).join(", ");

	const ICON = { met: "check-circle", open: "circle", blocked: "alert", skipped: "minus" } as const;
	const TONE = { met: "text-ok-text", open: "text-fg-muted", blocked: "text-warn-text", skipped: "text-fg-muted" } as const;
	const WORD: Record<CriterionRow["state"], string> = { met: "Met", open: "Open", blocked: "Blocked by the base branch", skipped: "Skipped" };
	const skipped = $derived(container.criteria.skipped.length);
	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

<PageCard title="Criteria" data={{ "data-project-card": "criteria" }}>
	{#snippet aside()}{criteria.done} of {criteria.total} met{skipped ? ` · ${skipped} skipped` : ""}{/snippet}
	<div class="flex flex-col gap-2" data-criteria={`${criteria.done}/${criteria.total}`}>
		<PlanBar done={criteria.done} total={criteria.total} unit="criteria" legend />
	</div>
	{#if check}
		<p class={["m-0 min-w-0 text-small [overflow-wrap:anywhere]", check.ok ? "text-fg-muted" : "text-danger-text"]} data-last-check={check.ok ? "passed" : "failed"}>
			Last check <span class="font-mono">{check.command}</span>, {check.ok ? "passed" : `failed with exit code ${check.exitCode}`}, {relativeTime(check.at)}
		</p>
	{/if}
	{#if rows.length > 0}
		<ul class="m-0 flex list-none flex-col gap-0.5 p-0" data-criteria-rows>
			{#each shown.rows as row, i (i)}
				<li class="flex items-start gap-2 py-1 text-body" data-criterion={row.state}>
					<Icon name={ICON[row.state]} size={18} class="mt-0.5 flex-none {TONE[row.state]}" label={WORD[row.state]} />
					<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", row.state === "skipped" && "text-fg-muted"]}>
						{row.text}
						{#if row.skip}<span class="block text-small text-fg-muted">Skipped{row.skip.by ? ` by ${row.skip.by}` : ""}{row.skip.reason ? `: ${row.skip.reason}` : ""}</span>{/if}
						{#if row.reason}<span class={["block text-small", row.state === "blocked" ? "text-warn-text" : "text-fg-muted"]}>Open: {row.reason}</span>{/if}
						{#if row.tick}<span class="block text-small text-fg-muted">Checked {relativeTime(row.tick.at)}{Object.keys(row.tick.commits).length ? ` on ${commits(row.tick.commits)}` : ""}</span>{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-1">
		{#if shown.more > 0}
			<button type="button" class={LINK} data-criteria-more onclick={() => (all = true)}>Show {shown.more} more {shown.more === 1 ? "criterion" : "criteria"}</button>
		{:else if all && rows.length > criteriaWindow(rows).rows.length}
			<button type="button" class={LINK} onclick={() => (all = false)}>Show fewer criteria</button>
		{/if}
		<button type="button" class={LINK} onclick={onspec}>Open the spec</button>
	</div>
</PageCard>
