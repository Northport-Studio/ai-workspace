<script lang="ts">
	/*
	 * The Plan tab of a project's page: the steps of its plan (`ProjectProgress`, with Answer on a step that waits)
	 * beside its acceptance criteria, under one filter and one search for both. An open criterion can be skipped from
	 * its ⋯ menu ("Skip this criterion?", a popover beside it, a bottom sheet on a phone); a skipped one is greyed and
	 * can be restored. On a phone the two lists are one at a time, picked with Steps | Criteria.
	 */
	import { Button, Icon, IconButton, Menu, MenuItem, Popover, Segmented, Sheet, TextArea, TextField } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import ProjectProgress from "./ProjectProgress.svelte";
	import { projectPlan } from "./progress.ts";
	import { criteriaRows, type CriterionRow, type SpecOutline } from "./project-page.ts";

	interface Props {
		container: ContainerDto;
		/** Met and total right now: the open spec's, else the project's. */
		criteria: { done: number; total: number };
		/** The spec's checklist, empty until it has been read. */
		outline: SpecOutline["criteria"];
		/** The steps beside the criteria; below it, the criteria under the steps. */
		columns: boolean;
		phone: boolean;
		/** May skip and restore criteria. */
		canEdit: boolean;
		busy: boolean;
		onanswer: () => void;
		/** Resolves to whether it was skipped. */
		onskip: (text: string, reason: string) => Promise<boolean>;
		onrestore: (text: string) => void;
	}

	let { container, criteria, outline, columns, phone, canEdit, busy, onanswer, onskip, onrestore }: Props = $props();

	type Filter = "all" | "open" | "needs" | "done";
	let filter = $state<Filter>("all");
	let query = $state("");
	/** On a phone: which list shows. */
	let list = $state<"steps" | "criteria">("steps");

	const plan = $derived(projectPlan(container));
	const steps = $derived(plan?.steps ?? []);
	const rows = $derived(criteriaRows(outline, container.criteria));
	const isOpen = (row: CriterionRow) => row.state === "open" || row.state === "blocked";
	const counts = $derived({
		all: steps.length + rows.length,
		open: steps.filter((step) => step.status !== "done").length + rows.filter(isOpen).length,
		needs: steps.filter((step) => step.status === "blocked").length,
		done: steps.filter((step) => step.status === "done").length + rows.filter((row) => row.state === "met").length,
	});
	const FILTERS: { value: Filter; label: string }[] = [
		{ value: "all", label: "Everything" },
		{ value: "open", label: "Open" },
		{ value: "needs", label: "Needs you" },
		{ value: "done", label: "Done" },
	];

	const matches = (row: CriterionRow) => {
		const wanted = query.trim().toLowerCase();
		return !wanted || row.text.toLowerCase().includes(wanted);
	};
	const shownRows = $derived(rows.filter(matches));
	const groups = $derived(
		[
			{ id: "open", label: "Open", rows: filter === "all" || filter === "open" ? shownRows.filter(isOpen) : [] },
			{ id: "met", label: "Met", rows: filter === "all" || filter === "done" ? shownRows.filter((row) => row.state === "met") : [] },
			{ id: "skipped", label: "Skipped", rows: filter === "all" ? shownRows.filter((row) => row.state === "skipped") : [] },
		].filter((group) => group.rows.length > 0),
	);
	const skipped = $derived(rows.filter((row) => row.state === "skipped").length);
	const left = $derived(Math.max(0, criteria.total - criteria.done - skipped));
	const width = (n: number) => (criteria.total > 0 ? (n / criteria.total) * 100 : 0);
	const check = $derived(container.criteria.lastCheck);

	// ── Skipping one ───────────────────────────────────────────────────
	/** The ⋯ menu of an open criterion, while it is open. */
	let menu = $state.raw<{ text: string; anchor: HTMLElement } | null>(null);
	/** "Skip this criterion?", while it is asked. */
	let asking = $state.raw<{ text: string; anchor: HTMLElement } | null>(null);
	let reason = $state("");
	async function confirmSkip() {
		if (!asking) return;
		if (await onskip(asking.text, reason)) {
			asking = null;
			reason = "";
		}
	}
	const cancelSkip = () => ((asking = null), (reason = ""));

	const ICON = { met: "check-circle", open: "circle", blocked: "alert", skipped: "minus" } as const;
	const TONE = { met: "text-ok-text", open: "text-fg-muted", blocked: "text-warn-text", skipped: "text-fg-muted" } as const;
	const WORD = { met: "Met", open: "Open", blocked: "Blocked by the base branch", skipped: "Skipped" } as const;
	const EXPLAIN = "The agent stops working on it. It counts as skipped, not met: the report and the pull request say so, and merging no longer waits for it.";
</script>

<div class="flex min-w-0 flex-col gap-3" data-plan-tab>
	<div class={["flex min-w-0 gap-2", phone ? "flex-col" : "flex-wrap items-center"]}>
		<div class="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-plan-filter>
			<Segmented items={FILTERS.map((item) => ({ value: item.value, label: item.value === "all" ? item.label : `${item.label} ${counts[item.value]}` }))} value={filter} label="Show" onchange={(value) => (filter = value as Filter)} />
		</div>
		<span class="flex-1 max-sm:hidden"></span>
		<TextField type="search" size={phone ? "lg" : "sm"} placeholder="Find a step or criterion…" value={query} class={phone ? "w-full" : "w-[280px]"} oninput={(value) => (query = value)} />
		{#if phone}
			<div data-plan-switch>
				<Segmented items={[{ value: "steps", label: `Steps ${plan ? `${plan.done}/${plan.total}` : ""}`.trim() }, { value: "criteria", label: `Criteria ${criteria.done}/${criteria.total}` }]} value={list} label="List" onchange={(value) => (list = value as "steps" | "criteria")} />
			</div>
		{/if}
	</div>

	<div class={["grid min-w-0 items-start gap-4", columns && !phone ? "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "grid-cols-1"]}>
		{#if !phone || list === "steps"}
			<div class="min-w-0 text-body" data-plan-steps>
				<ProjectProgress {container} {onanswer} {filter} {query} bare />
			</div>
		{/if}
		{#if !phone || list === "criteria"}
			<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" aria-label="Acceptance criteria" data-plan-criteria={`${criteria.done}/${criteria.total}`} data-plan-skipped={skipped}>
				<div class="flex min-h-11 flex-wrap items-center gap-x-2 border-b border-line py-1 pl-4 pr-4">
					<h2 class="m-0 min-w-0 flex-1 text-body font-bold text-fg">Acceptance criteria</h2>
					<span class="text-small text-fg-muted" data-plan-criteria-count>{criteria.done} of {criteria.total} met{skipped ? ` · ${skipped} skipped` : ""}</span>
				</div>
				<div class="flex min-w-0 flex-col gap-3 p-4">
					{#if criteria.total === 0}
						<p class="m-0 text-small text-fg-muted">The spec has no acceptance criteria.</p>
					{:else}
						<span class="flex h-2 overflow-hidden rounded-control bg-surface-active" role="img" aria-label="{criteria.done} met, {skipped} skipped, {left} open">
							<span class="block h-full bg-ok" style="width:{width(criteria.done)}%"></span>
							<span class="block h-full bg-line-strong" style="width:{width(skipped)}%"></span>
						</span>
						<span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-muted">
							<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-ok" aria-hidden="true"></span>{criteria.done} met</span>
							{#if skipped}<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-line-strong" aria-hidden="true"></span>{skipped} skipped</span>{/if}
							<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-surface-active" aria-hidden="true"></span>{left} open</span>
						</span>
					{/if}
					{#if check}
						<p class={["m-0 min-w-0 text-small [overflow-wrap:anywhere]", check.ok ? "text-fg-muted" : "text-danger-text"]}>
							Last check <span class="font-mono">{check.command}</span>, {check.ok ? "passed" : `failed with exit code ${check.exitCode}`}, {relativeTime(check.at)}
						</p>
					{/if}
					{#each groups as group (group.id)}
						<div class="flex min-w-0 flex-col gap-0.5" data-criteria-group={group.id}>
							<h3 class="m-0 text-small font-semibold text-fg">{group.label} <span class="font-normal text-fg-muted">{group.rows.length}</span></h3>
							<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
								{#each group.rows as row (row.text)}
									<li class={["flex items-start gap-2 rounded-control px-1 py-1 text-body", asking?.text === row.text && "bg-surface-active"]} data-criterion={row.state}>
										<Icon name={ICON[row.state]} size={18} class="mt-0.5 flex-none {TONE[row.state]}" label={WORD[row.state]} />
										<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", row.state === "skipped" && "text-fg-muted"]}>
											{row.text}
											{#if row.reason}<span class={["block text-small", row.state === "blocked" ? "text-warn-text" : "text-fg-muted"]}>Open: {row.reason}</span>{/if}
											{#if row.skip}<span class="block text-small text-fg-muted">Skipped{row.skip.by ? ` by ${row.skip.by}` : ""}{row.skip.reason ? `: ${row.skip.reason}` : ""}</span>{/if}
										</span>
										{#if canEdit && isOpen(row)}
											<span class="flex flex-none" data-criterion-menu>
												<IconButton label="More for this criterion" size={phone ? 44 : 28} variant="bare" disabled={busy} onclick={(event) => (menu = { text: row.text, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={16} /></IconButton>
											</span>
										{:else if canEdit && row.state === "skipped"}
											<span class="flex flex-none" data-criterion-restore><Button variant="ghost" size="sm" disabled={busy} onclick={() => onrestore(row.text)}>Restore</Button></span>
										{/if}
									</li>
								{/each}
							</ul>
						</div>
					{:else}
						{#if criteria.total > 0}<p class="m-0 text-small text-fg-muted" data-criteria-none>{filter === "needs" ? "No criterion waits on you." : "No criterion matches."}</p>{/if}
					{/each}
				</div>
			</section>
		{/if}
	</div>
</div>

{#if menu}
	<Menu anchor={menu?.anchor ?? null} placement="bottom-end" width={200} label="Criterion" onclose={() => (menu = null)}>
		<MenuItem
			onselect={() => {
				const picked = menu;
				menu = null;
				asking = picked;
			}}>Skip criterion…</MenuItem
		>
	</Menu>
{/if}

{#snippet skipForm()}
	{#if asking}
		<div class="flex flex-col gap-3" data-skip-criterion>
			<p class="m-0 text-body text-fg [overflow-wrap:anywhere]">“{asking?.text}”</p>
			<p class="m-0 text-small text-fg-muted">{EXPLAIN}</p>
			<TextArea value={reason} label="Why (optional)" placeholder="Why (optional), e.g. it comes in a later release" rows={2} oninput={(value) => (reason = value)} />
			<div class={["flex gap-2", phone ? "flex-col-reverse" : "justify-end"]}>
				<Button variant="secondary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} onclick={cancelSkip}>Cancel</Button>
				<Button variant="primary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} loading={busy} onclick={() => void confirmSkip()}>Skip criterion</Button>
			</div>
		</div>
	{/if}
{/snippet}

{#if asking}
	{#if phone}
		<Sheet title="Skip this criterion?" placement="bottom" onclose={cancelSkip}>{@render skipForm()}</Sheet>
	{:else}
		<Popover anchor={asking?.anchor ?? null} placement="bottom-end" width={340} label="Skip this criterion?" onclose={cancelSkip}>
			<h3 class="m-0 mb-2 text-body font-bold">Skip this criterion?</h3>
			{@render skipForm()}
		</Popover>
	{/if}
{/if}
