<script lang="ts">
	/*
	 * The item's Plan tab (step W12): the approval bar while the agent's plan waits for a person ("Approve plan and
	 * run", "Request changes" with a note); how far it is; what was asked; the agent's steps beside the done criteria
	 * under one filter and one search, the criteria by priority, tag and area (skip with a note, take a skip back), with
	 * what holds the merge and the last check; the spec itself and what it refers to. Stateless: the `ItemPlan` system
	 * (or its data and handlers) comes from the route page; only the filters are kept here.
	 */
	import { timeAgo } from "@yard/shared";
	import { Alert, Badge, Button, EmptyState, Icon, ObjectChip, SearchField, Segmented, TextArea, type ObjectType } from "@yard/shared/ui";
	import type { ProjectLinkKind } from "@yard/shared/contract";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { criteriaSummary, filterCriteria, groupCriteria, type CriteriaFilter, type CriterionRow } from "#lib/container/project-page.ts";
	import CriteriaTiles from "./CriteriaTiles.svelte";
	import ProgressSteps from "./ProgressSteps.svelte";
	import { filterPhases, PRIORITY_LABELS, specBody, type PlanView } from "./plan.svelte.ts";

	interface Props {
		plan: PlanView;
		/** Where a spec reference opens. */
		refHref?: (ref: { kind: ProjectLinkKind; id: string }) => string | undefined;
		/** Where a file of the item's folder opens (`spec.md`). */
		fileHref?: (path: string) => string | null;
		/** A step waits on a person: open the chat. */
		onanswer?: () => void;
	}

	let { plan, refHref, fileHref, onanswer }: Props = $props();

	$effect(() => plan.load?.());

	const REF_TYPE: Record<ProjectLinkKind, ObjectType> = { doc: "doc", prototype: "prototype", file: "file", project: "issue", research: "doc" };
	const ICON = { met: "circle-check", open: "circle", blocked: "circle-alert", skipped: "ban" } as const;
	const FILTERS = [
		{ value: "all", label: "Everything" },
		{ value: "open", label: "Open" },
		{ value: "needs", label: "Needs you" },
		{ value: "done", label: "Done" },
	] as const;

	let show = $state<CriteriaFilter["state"]>("all"); // ui-state: the filter picked
	let priority = $state<CriteriaFilter["priority"]>("all"); // ui-state: the priority picked
	let tags = $state<string[]>([]); // ui-state: the tags picked
	let query = $state(""); // ui-state: the search field's text
	let groupBy = $state<"area" | "priority" | "none">("area"); // ui-state: the grouping picked
	let folded = $state<string[]>([]); // ui-state: the groups folded shut
	let wholeRequest = $state(false); // ui-state: a long request shows in full

	const rows = $derived(plan.rows);
	const steps = $derived(plan.phases.flatMap((p) => p.steps));
	const isOpen = (r: CriterionRow) => r.state === "open" || r.state === "blocked";
	const counts = $derived({
		all: 0,
		open: steps.filter((s) => s.status !== "done").length + rows.filter(isOpen).length,
		needs: steps.filter((s) => s.status === "blocked").length,
		done: steps.filter((s) => s.status === "done").length + rows.filter((r) => r.state === "met").length,
	});
	const summary = $derived(criteriaSummary(rows, true));
	const by = $derived(groupBy === "priority" && !summary.ranked ? "area" : groupBy);
	const groups = $derived(groupCriteria(filterCriteria(rows, { state: show, priority, tags, query }), rows, by));
	const phases = $derived(filterPhases(plan.phases, show, query));
	const narrowed = $derived(show !== "all" || priority !== "all" || tags.length > 0 || !!query.trim());
	const empty = $derived(!plan.waiting && !steps.length && !rows.length && !plan.refs.length && !plan.spec && !plan.request);
	const stepsDone = $derived(steps.filter((s) => s.status === "done").length);
	const met = $derived(rows.filter((r) => r.state === "met").length);
	const skipped = $derived(rows.filter((r) => r.state === "skipped").length);
	const now = $derived(steps.find((s) => s.status === "blocked") ?? steps.find((s) => s.status === "in_progress") ?? null);
	const specHtml = $derived(plan.spec ? renderMarkdown(specBody(plan.spec, rows.length > 0), { fileHref: fileHref ? (p) => fileHref(p) : undefined }) : "");
	const specHref = $derived(fileHref?.("spec.md") ?? null);

	const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
	function clear() {
		show = "all";
		priority = "all";
		tags = [];
		query = "";
	}
</script>

{#snippet line(l: CriterionRow)}
	<li class={["crit", l.state]} data-criterion={l.state}>
		<Icon name={ICON[l.state]} class="p-i ic" />
		<div class="txt">
			<div class="wrap">{l.text}</div>
			{#if l.state === "skipped"}
				<div class="p-c3 sub">Skipped{l.skip?.by ? ` by ${l.skip.by}` : ""}{l.skip?.reason ? `: ${l.skip.reason}` : ""}</div>
			{:else if l.reason}
				<div class="p-c3 sub">{l.reason}{l.state === "blocked" ? " · does not hold the merge" : ""}</div>
			{:else if l.tick}
				<div class="p-c3 sub">Checked {timeAgo(l.tick.at)}{#each Object.values(l.tick.commits).slice(0, 2) as sha (sha)} · <span class="p-mono">{sha.slice(0, 7)}</span>{/each}</div>
			{/if}
			{#if plan.skipping?.text === l.text}
				<div class="skipnote">
					<TextArea value={plan.skipping.reason} rows={2} ariaLabel="Why skip it" placeholder="Why skip it (optional)" autofocus oninput={(v) => plan.skipping && (plan.skipping.reason = v)} />
					<div class="p-c3 sub">The agent stops working on it, and merging no longer waits for it.</div>
					<div class="row">
						<Button size="sm" variant="primary" loading={plan.busy === "skip"} onclick={() => void plan.skip()} data-criterion-skip-confirm>Skip it</Button>
						<Button size="sm" onclick={() => (plan.skipping = null)}>Cancel</Button>
					</div>
				</div>
			{/if}
		</div>
		<span class="marks">
			{#each l.tags as t (t)}<Badge tone="outline">#{t}</Badge>{/each}
			{#if summary.ranked && by !== "priority"}<Badge tone={l.priority === "must" ? "danger" : l.priority === "should" ? "warning" : "neutral"}>{PRIORITY_LABELS[l.priority]}</Badge>{/if}
		</span>
		{#if plan.canEdit && isOpen(l) && plan.skipping?.text !== l.text}
			<Button size="sm" variant="ghost" onclick={() => plan.askSkip(l.text)} data-criterion-skip>Skip</Button>
		{:else if plan.canEdit && l.state === "skipped"}
			<Button size="sm" variant="ghost" loading={plan.busy === "restore"} onclick={() => void plan.restore(l.text)} data-criterion-restore>Restore</Button>
		{/if}
	</li>
{/snippet}

<div class="scroll">
<div class="plan" data-item-plan>
	{#if plan.waiting}
		<section class="p-card approval" data-plan-approval>
			<div class="ah">
				<Icon name="list-checks" class="p-i" />
				<div>
					<b>The plan waits for you</b>
					<div class="p-c3">The agent planned first. Approve it to let the agent run, or say what to change.</div>
				</div>
			</div>
			{#if plan.note !== null}
				<TextArea value={plan.note} rows={3} ariaLabel="What to change" placeholder="What should the agent change?" autofocus oninput={(v) => (plan.note = v)} />
				<div class="row">
					<Button variant="primary" loading={plan.busy === "changes"} disabled={!plan.note.trim()} onclick={() => void plan.sendChanges()} data-plan-send-changes>Send to the agent</Button>
					<Button onclick={() => plan.cancelChanges()}>Cancel</Button>
				</div>
			{:else}
				<div class="row">
					<Button variant="primary" icon="play" loading={plan.busy === "approve"} onclick={() => void plan.approve()} data-plan-approve>Approve plan and run</Button>
					<Button onclick={() => plan.askChanges()} data-plan-request-changes>Request changes</Button>
				</div>
			{/if}
		</section>
	{/if}
	{#if plan.error}<p class="p-c2 err" role="alert"><Icon name="circle-alert" class="p-i" /> {plan.error}</p>{/if}

	{#if empty}
		<EmptyState title="No plan yet" icon="list-checks">The agent's steps, what done looks like and the spec show here once it has planned the work. Start it with “Plan first” to approve the plan before anything is built.</EmptyState>
	{:else}
		{#if plan.request}
			<section class="request" data-plan-request>
				<div class="p-c3 sub">{plan.request.by ? `${plan.request.by} asked` : "Asked"} {timeAgo(plan.request.at)}</div>
				<div class={["wrap asked", !wholeRequest && plan.request.text.length > 320 && "cut"]}>{plan.request.text}</div>
				{#if plan.request.text.length > 320}<button type="button" class="p-link more" aria-expanded={wholeRequest} onclick={() => (wholeRequest = !wholeRequest)}>{wholeRequest ? "Show less" : "Show all of it"}</button>{/if}
			</section>
		{/if}

		{#if steps.length || rows.length}
			<div class="facts" data-plan-facts>
				{#if steps.length}
					<div class="fact">
						<span><b>{stepsDone}</b> <span class="p-c3">of {steps.length} steps done</span></span>
						<span class="p-progress" style:--v={`${Math.round((stepsDone / steps.length) * 100)}%`} role="progressbar" aria-valuenow={stepsDone} aria-valuemin={0} aria-valuemax={steps.length} aria-label="Steps done"><span></span></span>
					</div>
				{/if}
				{#if rows.length}
					<div class="fact">
						<span><b>{met}</b> <span class="p-c3">of {rows.length} criteria met{skipped ? ` · ${skipped} skipped` : ""}</span></span>
						<span class="p-progress success" style:--v={`${Math.round((met / Math.max(1, rows.length - skipped)) * 100)}%`} role="progressbar" aria-valuenow={met} aria-valuemin={0} aria-valuemax={rows.length} aria-label="Criteria met"><span></span></span>
					</div>
				{/if}
				{#if now}<div class="fact now"><span class="p-c3">{now.status === "blocked" ? "Waits for you" : "Now"}</span><span class="wrap">{now.text}</span></div>{/if}
			</div>
		{/if}

		{#if plan.holding}
			<Alert tone="warning" title={`${plan.holding} ${plan.holding.startsWith("1 ") ? "holds" : "hold"} up the merge`}>
				Let the agent take {plan.holding.startsWith("1 ") ? "it" : "them"} on, or accept the work as it is.
				{#snippet action()}
					{#if plan.canEdit}
						<div class="row">
							<Button size="sm" onclick={() => plan.keepWorking()} data-plan-continue>Continue working</Button>
							<Button size="sm" variant="ghost" onclick={() => plan.accept()} data-plan-accept>Accept as is</Button>
						</div>
					{/if}
				{/snippet}
			</Alert>
		{/if}

		{#if steps.length + rows.length > 4}
			<div class="bar" data-plan-filter>
				<Segmented size="sm" label="Show" items={FILTERS.map((f) => ({ value: f.value, label: f.value === "all" ? f.label : `${f.label} ${counts[f.value]}` }))} value={show} onchange={(v) => (show = v as typeof show)} />
				{#if summary.ranked}
					<Segmented size="sm" role="radio" label="Priority" items={[{ value: "all", label: "Any priority" }, ...(["must", "should", "nice"] as const).map((p) => ({ value: p, label: `${PRIORITY_LABELS[p]} ${summary.priorities[p].total}` }))]} value={priority} onchange={(v) => (priority = v as typeof priority)} />
				{/if}
				<div class="find"><SearchField value={query} onchange={(v) => (query = v)} placeholder="Find a step, criterion or #tag" /></div>
			</div>
			{#if summary.tags.length || summary.areas.length > 1}
				<div class="bar">
					{#each summary.tags as t (t.tag)}<button type="button" class={["p-filter", tags.includes(t.tag) && "on"]} aria-pressed={tags.includes(t.tag)} onclick={() => (tags = toggle(tags, t.tag))} data-plan-tag={t.tag}>#{t.tag} <span class="p-c3">{t.open}/{t.total}</span></button>{/each}
					<span class="grow"></span>
					<Segmented size="sm" role="radio" label="Group by" items={[{ value: "area", label: "By area" }, ...(summary.ranked ? [{ value: "priority", label: "By priority" }] : []), { value: "none", label: "By state" }]} value={by} onchange={(v) => (groupBy = v as typeof groupBy)} />
				</div>
			{/if}
		{/if}

		<div class="cols" class:two={!!steps.length && !!rows.length}>
			{#if steps.length}
				<section class="sec" data-plan-steps>
					<h3 class="p-c3 h">Steps</h3>
					{#if phases.length}<ProgressSteps {phases} {onanswer} />{:else}<p class="p-c3 none">No step matches.</p>{/if}
				</section>
			{/if}
			{#if rows.length}
				<section class="sec" data-plan-criteria>
					<h3 class="p-c3 h">Done criteria</h3>
					{#if summary.ranked}<CriteriaTiles groups={plan.criteria} />{/if}
					{#if plan.check}
						<p class={["sub none", plan.check.ok ? "p-c3" : "bad"]} data-plan-check>Last check <span class="p-mono">{plan.check.command}</span> {plan.check.ok ? "passed" : `failed with exit code ${plan.check.exitCode}`}, {timeAgo(plan.check.at)}</p>
					{/if}
					{#each groups as g (g.id)}
						{@const shut = folded.includes(g.id)}
						<div data-criteria-group={g.id}>
							{#if groups.length > 1 || g.label !== "All criteria"}
								<button type="button" class="ghead" aria-expanded={!shut} onclick={() => (folded = toggle(folded, g.id))}>
									<Icon name={shut ? "chevron-right" : "chevron-down"} size={14} /><b>{g.label}</b>
									<span class="p-c3">{by === "none" ? g.rows.length : `${g.done} of ${g.total} met`}</span>
									{#if summary.ranked && by === "area" && g.mustOpen}<Badge tone="danger">{g.mustOpen} must open</Badge>{/if}
								</button>
							{/if}
							{#if !shut}<ul class="crits">{#each g.rows as l, i (i)}{@render line(l)}{/each}</ul>{/if}
						</div>
					{:else}
						<p class="p-c3 none">{show === "needs" ? "No criterion waits for you." : "No criterion matches."}</p>
					{/each}
				</section>
			{/if}
		</div>
		{#if narrowed}<button type="button" class="p-link more" onclick={clear} data-plan-clear>Clear filters</button>{/if}

		{#if plan.refs.length}
			<section class="sec" data-plan-refs>
				<h3 class="p-c3 h">It refers to</h3>
				<div class="refs">
					{#each plan.refs as r (r.kind + r.id)}<ObjectChip type={REF_TYPE[r.kind]} title={r.label} href={refHref?.(r)} />{/each}
				</div>
			</section>
		{/if}
		{#if specHtml.trim()}
			<section class="sec" data-plan-spec>
				<div class="spechead"><h3 class="p-c3 h">Spec</h3>{#if specHref}<a class="p-link" href={specHref}>Open spec.md</a>{/if}</div>
				<div class="md p-prose spec">{@html specHtml}</div>
			</section>
		{/if}
	{/if}
</div>
</div>

<style>
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		container-type: inline-size;
	}
	.plan {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		max-width: 1100px;
		padding: var(--s3);
	}
	.approval {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3);
		background: var(--accent-soft);
	}
	.ah {
		display: flex;
		gap: var(--s2);
		align-items: flex-start;
	}
	.row,
	.bar,
	.refs,
	.marks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
	}
	.row {
		gap: var(--s2);
	}
	.find {
		flex: 1 1 200px;
		max-width: 300px;
	}
	.grow {
		flex: 1;
	}
	.request {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
		background: var(--sunken);
	}
	.asked {
		white-space: pre-wrap;
	}
	.cut {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.wrap {
		overflow-wrap: anywhere;
	}
	.more {
		align-self: flex-start;
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2) var(--s4);
	}
	.fact {
		display: flex;
		flex: 1 1 180px;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
		font-variant-numeric: tabular-nums;
	}
	.now {
		flex: 2 1 260px;
		gap: 0;
	}
	.err {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
		color: var(--danger-text);
	}
	.bad {
		color: var(--danger-text);
	}
	.none {
		margin: 0;
	}
	.cols {
		display: grid;
		gap: var(--s4);
		align-items: start;
	}
	@container (min-width: 760px) {
		.cols.two {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		}
	}
	.sec {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-width: 0;
	}
	.h {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 500;
		text-transform: none;
	}
	.spechead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--s2);
	}
	.spec {
		max-width: 72ch;
	}
	.ghead {
		display: flex;
		align-items: center;
		gap: var(--s1);
		width: 100%;
		min-height: 28px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.ghead b {
		font-weight: 500;
	}
	.crits {
		display: flex;
		flex-direction: column;
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}
	.crit {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
		padding: var(--s1) 0;
		border-bottom: 1px solid var(--line);
	}
	.crit :global(.ic) {
		flex: none;
		margin-top: 2px;
		color: var(--text-3);
	}
	.crit.met :global(.ic) {
		color: var(--success-text);
	}
	.crit.blocked :global(.ic) {
		color: var(--warning-text);
	}
	.crit.skipped .wrap {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.txt {
		flex: 1;
		min-width: 0;
	}
	.sub {
		font-size: var(--text-sm);
	}
	.skipnote {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		margin-top: var(--s1);
	}
</style>
