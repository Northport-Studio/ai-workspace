<script lang="ts">
	/*
	 * The item's Plan tab (step W12): the approval bar while the agent's plan waits for a person ("Approve plan and
	 * run", "Request changes" with a note), the done criteria as Must / Should / Nice tiles and lines (skip with a note,
	 * take a skip back), the spec's references, and the agent's phases and steps. Stateless: the `ItemPlan` system
	 * (or its data and handlers) comes from the route page.
	 */
	import { Button, EmptyState, Icon, ObjectChip, TextArea, type ObjectType } from "@yard/shared/ui";
	import CriteriaTiles from "./CriteriaTiles.svelte";
	import ProgressSteps from "./ProgressSteps.svelte";
	import type { ProjectLinkKind } from "@yard/shared/contract";
	import type { CriterionLine, PlanView } from "./plan.svelte.ts";

	interface Props {
		plan: PlanView;
		/** Where a spec reference opens. */
		refHref?: (ref: { kind: ProjectLinkKind; id: string }) => string | undefined;
		/** A step waits on a person: open the conversation. */
		onanswer?: () => void;
	}

	let { plan, refHref, onanswer }: Props = $props();

	const REF_TYPE: Record<ProjectLinkKind, ObjectType> = { doc: "doc", prototype: "prototype", file: "file", project: "issue", research: "doc" };
	const empty = $derived(!plan.waiting && !plan.phases.length && !plan.lines.length && !plan.refs.length);
	const open = $derived(plan.lines.filter((l) => l.state === "open"));
	const rest = $derived(plan.lines.filter((l) => l.state !== "open"));
</script>

{#snippet line(l: CriterionLine)}
	<li class={["crit", l.state]} data-criterion={l.state}>
		<Icon name={l.state === "met" ? "circle-check" : l.state === "skipped" ? "ban" : "circle"} class="p-i ic" />
		<div class="txt">
			<div class="wrap">{l.text}</div>
			{#if l.state === "skipped"}
				<div class="p-c3 sub">Skipped{l.by ? ` by ${l.by}` : ""}{l.reason ? `: ${l.reason}` : ""}</div>
			{:else if l.reason}
				<div class="p-c3 sub">{l.reason}{l.blocked ? " · does not hold the merge" : ""}</div>
			{/if}
			{#if plan.skipping?.text === l.text}
				<div class="skipnote">
					<TextArea value={plan.skipping.reason} rows={2} ariaLabel="Why skip it" placeholder="Why skip it (optional)" autofocus oninput={(v) => plan.skipping && (plan.skipping.reason = v)} />
					<div class="row">
						<Button size="sm" variant="primary" loading={plan.busy === "skip"} onclick={() => void plan.skip()} data-criterion-skip-confirm>Skip it</Button>
						<Button size="sm" onclick={() => (plan.skipping = null)}>Cancel</Button>
					</div>
				</div>
			{/if}
		</div>
		{#if l.state === "open" && plan.skipping?.text !== l.text}
			<Button size="sm" variant="ghost" onclick={() => plan.askSkip(l.text)} data-criterion-skip>Skip</Button>
		{:else if l.state === "skipped"}
			<Button size="sm" variant="ghost" loading={plan.busy === "restore"} onclick={() => void plan.restore(l.text)} data-criterion-restore>Restore</Button>
		{/if}
	</li>
{/snippet}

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
		<EmptyState title="No plan yet" icon="list-checks">When an agent starts with “Plan first”, its plan shows here for you to approve.</EmptyState>
	{:else}
		{#if plan.criteria.length}
			<section class="sec" data-plan-criteria>
				<h3 class="p-c3 h">Done criteria</h3>
				<CriteriaTiles groups={plan.criteria} />
				<ul class="crits">
					{#each open as l (l.text)}{@render line(l)}{/each}
					{#each rest as l (l.text)}{@render line(l)}{/each}
				</ul>
			</section>
		{/if}
		{#if plan.refs.length}
			<section class="sec" data-plan-refs>
				<h3 class="p-c3 h">Spec references</h3>
				<div class="refs">
					{#each plan.refs as r (r.kind + r.id)}<ObjectChip type={REF_TYPE[r.kind]} title={r.label} href={refHref?.(r)} />{/each}
				</div>
			</section>
		{/if}
		{#if plan.phases.length}
			<section class="sec" data-plan-steps>
				<h3 class="p-c3 h">Steps</h3>
				<ProgressSteps phases={plan.phases} {onanswer} />
			</section>
		{/if}
	{/if}
</div>

<style>
	.plan {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		max-width: 760px;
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
	.row {
		display: flex;
		gap: var(--s2);
		flex-wrap: wrap;
	}
	.err {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
		color: var(--danger-text);
	}
	.sec {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.h {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 500;
		text-transform: none;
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
		margin-top: 2px;
		color: var(--text-3);
	}
	.crit.met :global(.ic) {
		color: var(--success-text);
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
	.refs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
	}
</style>
