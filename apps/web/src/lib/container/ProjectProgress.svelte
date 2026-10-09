<script lang="ts">
	/*
	 * A project's Progress tab: the plan from its progress file (phases, their steps and commits), and beside it the
	 * spec's acceptance criteria, the last check the agent ran, and the agent's time. Read from what the project
	 * already reports (`progress`, `criteria`); nothing new is asked of the API.
	 */
	import { Button, Icon, Status, type StatusTone } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		container: ContainerDto;
		/** "Answer": the chat opens on the agent's question. */
		onanswer: () => void;
		/** The spec, where the criteria are written. */
		onspec: () => void;
	}

	let { container, onanswer, onspec }: Props = $props();

	type Step = NonNullable<ContainerDto["progress"]>["phases"][number]["steps"][number];
	const progress = $derived(container.progress);
	const phases = $derived(progress?.phases ?? []);
	const steps = $derived(phases.flatMap((phase) => phase.steps));
	const done = $derived(steps.filter((step) => step.status === "done").length);
	const at = $derived(steps.findIndex((step) => step.status !== "done"));
	const waiting = $derived(container.agentState === "awaiting_input" || steps.some((step) => step.status === "blocked"));
	const headline = $derived(
		steps.length === 0
			? container.plan.length
				? `Step ${Math.min(container.plan.length, container.plan.filter((s) => s.status === "completed").length + 1)} of ${container.plan.length}`
				: "No plan yet"
			: done === steps.length
				? `All ${steps.length} steps done`
				: `Step ${at + 1} of ${steps.length}${waiting ? ", paused for your answer" : progress?.state === "blocked" ? ", blocked" : ""}`,
	);
	/** The phase being worked on: it is open, the others are closed. */
	const current = $derived(progress?.currentPhase ?? phases.findIndex((phase) => phase.steps.some((step) => step.status !== "done")) + 1);

	function phaseStatus(list: Step[]): { label: string; tone: StatusTone } {
		if (list.every((step) => step.status === "done")) return { label: "Done", tone: "ok" };
		if (list.some((step) => step.status === "blocked")) return { label: "Needs input", tone: "warn" };
		if (list.some((step) => step.status === "in_progress" || step.status === "done")) return { label: "Working", tone: "info" };
		return { label: "Not started", tone: "neutral" };
	}

	const STEP_ICON = { done: "check-circle", in_progress: "loader", blocked: "alert", pending: "circle" } as const;
	const STEP_TONE = { done: "text-ok-text", in_progress: "text-info-text", blocked: "text-warn-text", pending: "text-fg-muted" } as const;
	const criteria = $derived(container.criteria);
	const check = $derived(criteria.lastCheck);
	const commits = (shas: Record<string, string>) => Object.entries(shas).map(([repo, sha]) => `${repo} ${sha.slice(0, 7)}`).join(", ");
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-y-auto" data-project-progress>
	<div class="mx-auto grid w-full max-w-[1100px] grid-cols-1 gap-8 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_320px]">
		<section class="flex min-w-0 flex-col gap-4" aria-labelledby="progress-plan">
			<div class="flex flex-col gap-2">
				<h2 id="progress-plan" class="m-0 text-h3 font-bold">Plan</h2>
				<p class="m-0 text-body" data-progress-headline>{headline}</p>
				{#if steps.length}
					<div class="flex h-2 gap-0.5" role="img" aria-label="{done} of {steps.length} steps done">
						{#each steps as step, i (i)}
							<span class={["h-full flex-1 rounded-control", step.status === "done" ? "bg-ok" : step.status === "blocked" ? "bg-warn" : step.status === "in_progress" ? "bg-info" : "bg-surface-active"]}></span>
						{/each}
					</div>
				{/if}
				{#if progress?.lastAction}<p class="m-0 text-small text-fg-muted">Last: {progress.lastAction}{progress.updated ? `, ${relativeTime(progress.updated)}` : ""}</p>{/if}
			</div>

			{#if phases.length === 0 && container.plan.length}
				<ol class="m-0 flex list-none flex-col gap-1 rounded-panel border border-line bg-surface p-3">
					{#each container.plan as item, i (i)}
						<li class="flex items-start gap-2 text-body"><Icon name={item.status === "completed" ? "check-circle" : item.status === "in_progress" ? "loader" : "circle"} size={18} class="mt-0.5 flex-none text-fg-muted" />{item.text}</li>
					{/each}
				</ol>
			{:else if phases.length === 0}
				<p class="m-0 rounded-panel border border-dashed border-line-strong p-4 text-body text-fg-muted">The agent writes its plan to the progress file when it starts work.</p>
			{/if}

			{#each phases as phase, p (p)}
				{@const status = phaseStatus(phase.steps)}
				{@const commit = phase.steps.findLast((step) => step.commit)?.commit}
				{@const finished = phase.steps.filter((step) => step.status === "done").length}
				<details class="group rounded-panel border border-line bg-surface" open={p + 1 === current} data-progress-phase={p + 1}>
					<summary class="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 [&::-webkit-details-marker]:hidden">
						<Icon name="chevron-right" size={16} class="flex-none text-fg-muted transition-transform duration-150 group-open:rotate-90" />
						<span class="min-w-0 flex-1 font-bold">{phase.title ?? "Steps"}</span>
						{#if commit}<span class="font-mono text-small text-fg-muted">{commit.slice(0, 7)}</span>{/if}
						<span class="flex-none text-small tabular-nums text-fg-muted" data-phase-count>{finished}/{phase.steps.length} done</span>
						<Status label={status.label} tone={status.tone} />
					</summary>
					<ol class="m-0 flex list-none flex-col gap-1 border-t border-line p-2">
						{#each phase.steps as step, s (s)}
							<li class={["flex flex-wrap items-start gap-x-2 gap-y-1 rounded-control px-2 py-1.5", step.status === "blocked" && "bg-warn-bg"]}>
								<Icon name={STEP_ICON[step.status]} size={18} class="mt-0.5 flex-none {STEP_TONE[step.status]}" label={step.status === "done" ? "Done" : step.status === "blocked" ? "Needs input" : step.status === "in_progress" ? "In progress" : "Not started"} />
								<span class="min-w-0 flex-1 basis-[240px] text-body">{step.n ? `${step.n}. ` : ""}{step.text}{#if step.note}<span class="block text-small text-fg-muted">{step.note}</span>{/if}</span>
								{#if step.status === "blocked"}<Button variant="primary" size="sm" onclick={onanswer}>Answer</Button>{/if}
							</li>
						{/each}
					</ol>
				</details>
			{/each}
		</section>

		<aside class="flex flex-col gap-6">
			<section class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4" aria-labelledby="progress-criteria">
				<h2 id="progress-criteria" class="m-0 text-body font-bold">Acceptance criteria</h2>
				{#if criteria.total === 0}
					<p class="m-0 text-small text-fg-muted">The spec has no acceptance criteria.</p>
				{:else}
					<p class="m-0 text-body">{criteria.done} of {criteria.total} met</p>
					<ul class="m-0 flex list-none flex-col gap-2 p-0 text-small">
						{#each criteria.ticks as tick (tick.text)}
							<li class="flex items-start gap-2"><Icon name="check-circle" size={16} class="mt-0.5 flex-none text-ok-text" label="Met" /><span>{tick.text}<span class="block text-fg-muted">Checked {relativeTime(tick.tickedAt)}{Object.keys(tick.commits).length ? ` on ${commits(tick.commits)}` : ""}</span></span></li>
						{/each}
						{#each criteria.open as item (item.text)}
							<li class="flex items-start gap-2"><Icon name="circle" size={16} class="mt-0.5 flex-none text-fg-muted" label="Open" /><span>{item.text}{#if item.reason}<span class="block text-fg-muted">Open: {item.reason}</span>{/if}</span></li>
						{/each}
					</ul>
					<Button variant="ghost" size="sm" class="self-start" onclick={onspec}>Open the spec</Button>
				{/if}
			</section>

			<section class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4" aria-labelledby="progress-check">
				<h2 id="progress-check" class="m-0 text-body font-bold">Last check</h2>
				{#if check}
					<p class="m-0 break-all font-mono text-small">{check.command}</p>
					<Status label={check.ok ? "Passed" : `Failed, exit code ${check.exitCode}`} tone={check.ok ? "ok" : "danger"} class="self-start" />
					<p class="m-0 text-small text-fg-muted">{relativeTime(check.at)}{Object.keys(check.commits).length ? `, on ${commits(check.commits)}` : ""}</p>
				{:else}
					<p class="m-0 text-small text-fg-muted">None yet. The agent records each check it runs with <span class="font-mono">yard check</span>.</p>
				{/if}
			</section>

			<section class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4" aria-labelledby="progress-time">
				<h2 id="progress-time" class="m-0 text-body font-bold">Time</h2>
				<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
					<dt class="text-fg-muted">Started</dt>
					<dd class="m-0">{relativeTime(container.createdAt)}</dd>
					<dt class="text-fg-muted">Last change</dt>
					<dd class="m-0">{relativeTime(container.updatedAt)}</dd>
					<dt class="text-fg-muted">Agent</dt>
					<dd class="m-0">{[container.agent.provider, container.agent.model, container.agent.effort].filter(Boolean).join(", ") || "Default"}</dd>
				</dl>
			</section>
		</aside>
	</div>
</div>
