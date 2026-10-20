<script lang="ts">
	/*
	 * A goal's Overview: the goal itself (its sentence and what goal.md holds), whether it is met (its criteria and the
	 * last check), what waits for the person, its last iterations, what the agent decided on its own (each with Change),
	 * and its stages.
	 */
	import { goto } from "$app/navigation";
	import { Button, Icon, PageCard } from "@yard/shared/ui";
	import { ITERATION_OUTCOME, ITERATION_REASON, type GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { goalHref, liveStages } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		base: string;
		canEdit: boolean;
	}

	let { session, goal, base, canEdit }: Props = $props();

	const LINK = "border-none bg-transparent p-0 text-small font-medium text-accent-text underline underline-offset-2 hover:text-fg";
	const stages = $derived(liveStages(goal));
	const d = $derived(goal.decisions);
	const met = $derived(goal.criteria.total ? goal.criteria.met / goal.criteria.total : 0);
	/** Criteria with where they stand: met (a done stage), or open with the stage they wait on. Five shown. */
	const criteria = $derived(
		stages.flatMap((s) => s.criteria.map((c) => ({ text: c.text, met: s.state === "done", stage: s.index }))).sort((a, b) => Number(b.met) - Number(a.met)),
	);
	const thisWeek = $derived((d?.assumed ?? []).slice(0, 5));

	let running = $state<number | null>(null);
	async function run(index: number) {
		running = index;
		try {
			const made = await session.goals!.runStage(goal.id, index);
			session.openContainer(made.containerId, made.slug);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			running = null;
		}
	}

	function onwaiting(kind: GoalDto["waiting"][number]["kind"]) {
		if (kind === "question") return session.layout?.setChat("open");
		if (kind === "secret" || kind === "apps") return goto(goalHref(base, goal.id, "apps"));
		if (kind === "design") return goto(goalHref(base, goal.id, "design"));
		return goto(goalHref(base, goal.id, "stages"));
	}
	const WAITING_ACTION = { question: "Answer", secret: "Set it", apps: "Review", design: "Open", stage: "Open", merge: "Open" } as const;
	const WAITING_ICON = { question: "question", secret: "key", apps: "globe", design: "palette", stage: "layers", merge: "merge" } as const;
</script>

<div class="grid min-w-0 grid-cols-2 items-start gap-4 max-lg:grid-cols-1" data-goal-overview>
	<div class="flex min-w-0 flex-col gap-4">
		<PageCard title="The goal" data={{ "data-goal-card": "goal" }}>
			{#snippet aside()}<a class={LINK} href={goalHref(base, goal.id, "decisions")}>Open goal.md</a>{/snippet}
			<div class="flex flex-col gap-3">
				<p class="m-0 whitespace-pre-wrap text-body text-fg">{goal.statement}</p>
				<div class="flex flex-wrap gap-1.5 text-small text-fg-muted">
					{#if d}
						<span class="rounded-control border border-line px-2 py-0.5">{d.total - d.limits} decisions</span>
						<span class="rounded-control border border-line px-2 py-0.5">{d.limits} limits</span>
					{/if}
					<span class="rounded-control border border-line px-2 py-0.5">{goal.criteria.total} criteria</span>
					<span class="rounded-control border border-line px-2 py-0.5">{stages.length} stages</span>
				</div>
			</div>
		</PageCard>

		<PageCard title="Goal met?" data={{ "data-goal-card": "met" }}>
			{#snippet aside()}<span class="text-small text-fg-muted">{goal.criteria.met} of {goal.criteria.total} criteria</span>{/snippet}
			<div class="flex flex-col gap-3">
				<div class="h-2 overflow-hidden rounded-control bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={goal.criteria.total} aria-valuenow={goal.criteria.met} aria-label="Criteria met">
					<div class="h-full bg-ok" style="width:{Math.round(met * 100)}%"></div>
				</div>
				{#if goal.lastCheck}
					<p class="m-0 text-small text-fg-muted" data-goal-last-check>
						Last checked{#if goal.lastCheck.branch} on <code class="font-mono">{goal.lastCheck.branch}</code>{/if}: <code class="font-mono">{goal.lastCheck.command}</code>
						{goal.lastCheck.ok ? "passed" : "failed"}, {relativeTime(goal.lastCheck.at)}
					</p>
				{/if}
				{#if criteria.length}
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each criteria.slice(0, 5) as c (c.text)}
							<li class="flex items-start gap-2 text-body">
								<Icon name={c.met ? "check-circle" : "circle"} size={18} class={`mt-0.5 flex-none ${c.met ? "text-ok-text" : "text-fg-muted"}`} />
								<span class="flex min-w-0 flex-col">
									<span>{c.text}</span>
									{#if !c.met}<span class="text-small text-fg-muted">Open: stage {c.stage}</span>{/if}
								</span>
							</li>
						{/each}
					</ul>
					<a class={LINK} href={goalHref(base, goal.id, "stages")}>All {criteria.length} criteria</a>
				{:else}
					<p class="m-0 text-small text-fg-muted">The criteria come with the plan, once the decisions are made.</p>
				{/if}
			</div>
		</PageCard>
	</div>

	<div class="flex min-w-0 flex-col gap-4">
		<PageCard title="Waiting for you" flush data={{ "data-goal-card": "waiting" }}>
			{#snippet aside()}<span class="text-small text-fg-muted">{goal.waiting.length}</span>{/snippet}
			{#if goal.waiting.length}
				<ul class="m-0 flex list-none flex-col p-0">
					{#each goal.waiting as item, i (i)}
						<li class="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0" data-goal-waiting={item.kind}>
							<Icon name={WAITING_ICON[item.kind]} size={18} class="flex-none text-fg-muted" />
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-body font-semibold">{item.title}</span>
								<span class="text-small text-fg-muted">{item.detail}</span>
							</span>
							{#if canEdit}<Button variant="secondary" size="sm" onclick={() => onwaiting(item.kind)}>{WAITING_ACTION[item.kind]}</Button>{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-4 py-3 text-small text-fg-muted">Nothing waits for you right now.</p>
			{/if}
		</PageCard>

		<PageCard title="Iterations" flush data={{ "data-goal-card": "iterations" }}>
			{#snippet aside()}<a class={LINK} href={goalHref(base, goal.id, "activity")}>All in Activity</a>{/snippet}
			{#if goal.iterations.length}
				<ul class="m-0 flex list-none flex-col p-0">
					{#each goal.iterations.slice(0, 4) as it (it.id)}
						<li class="flex items-start gap-3 border-t border-line px-4 py-3 first:border-t-0" data-goal-iteration-row={it.index} data-goal-iteration-outcome={it.running ? "running" : it.outcome}>
							<Icon name={it.running ? "loader" : it.outcome === "no-change" || it.outcome === "error" ? "alert" : it.outcome === "waiting" ? "clock" : "check-circle"} size={16} class={`mt-0.5 flex-none ${it.running ? "text-info-text" : it.outcome === "progress" ? "text-ok-text" : it.outcome === "waiting" ? "text-warn-text" : "text-fg-muted"}`} />
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-body"><span class="font-semibold">{it.index}</span> · {it.detail ?? ITERATION_REASON[it.reason]}</span>
								<span class="text-small text-fg-muted">{it.running ? "Running" : it.outcome ? ITERATION_OUTCOME[it.outcome] : "Ended"}{it.summary ? ` · ${it.summary}` : ""} · {relativeTime(it.startedAt)}</span>
							</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-4 py-3 text-small text-fg-muted">The first iteration starts once the goal agent reads the goal.</p>
			{/if}
		</PageCard>

		<PageCard title="Decided on its own" flush data={{ "data-goal-card": "assumed" }}>
			{#snippet aside()}<span class="text-small text-fg-muted">{d?.assumed.length ?? 0}</span>{/snippet}
			{#if thisWeek.length}
				<ul class="m-0 flex list-none flex-col p-0">
					{#each thisWeek as row (`${row.section}:${row.key}`)}
						<li class="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0" data-goal-assumed={row.key}>
							<Icon name="pencil" size={16} class="flex-none text-fg-muted" />
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-body">{row.key}: {row.value}</span>
								<span class="text-small text-fg-muted">{row.section}{row.why ? ` · from “${row.why}”` : ""}</span>
							</span>
							{#if canEdit}<Button variant="ghost" size="sm" href={goalHref(base, goal.id, "decisions")}>Change</Button>{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-4 py-3 text-small text-fg-muted">{goal.autonomy === "autopilot" ? "Nothing yet. On Autopilot, what it decides itself is listed here so you can change it." : "On “Ask me” it decides nothing on its own."}</p>
			{/if}
		</PageCard>

		<PageCard title="Stages" flush data={{ "data-goal-card": "stages" }}>
			{#snippet aside()}<a class={LINK} href={goalHref(base, goal.id, "stages")}>Open Stages</a>{/snippet}
			{#if stages.length}
				<ul class="m-0 flex list-none flex-col p-0">
					{#each stages as stage (stage.id)}
						<li class="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0" data-goal-stage-row={stage.index}>
							<Icon name={stage.state === "done" ? "check-circle" : stage.state === "paused" ? "pause" : stage.state === "building" ? "loader" : "circle"} size={18} class={`flex-none ${stage.state === "done" ? "text-ok-text" : stage.state === "building" ? "text-info-text" : "text-fg-muted"}`} />
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-body">{stage.index} · {stage.title}</span>
								<span class="text-small text-fg-muted">
									{#if stage.state === "done"}On {stage.tag ? `main · tag ${stage.tag}` : "main"}{:else if stage.state === "paused"}Paused after step {stage.pausedAtStep ?? 0}{stage.stepsTotal ? ` of ${stage.stepsTotal}` : ""} · its preview keeps running{:else if stage.state === "building"}Building{stage.stepsTotal ? ` · step ${Math.min((stage.stepsDone ?? 0) + 1, stage.stepsTotal)} of ${stage.stepsTotal}` : ""}{:else}{stage.criteria.length} criteria{/if}
								</span>
							</span>
							{#if stage.state === "done" && canEdit}
								<Button variant="secondary" size="sm" loading={running === stage.index} onclick={() => run(stage.index)}><Icon name="play" size={14} />Run</Button>
							{:else if (stage.state === "building" || stage.state === "paused") && stage.containerSlug}
								<Button variant="secondary" size="sm" href={session.containerHref(stage.containerSlug)}><Icon name="external" size={14} />Preview</Button>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-4 py-3 text-small text-fg-muted">The stages are planned once the decisions are made.</p>
			{/if}
		</PageCard>
	</div>
</div>
