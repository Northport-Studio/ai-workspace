<script lang="ts">
	/*
	 * A project's plan and progress, under the text of its opened spec: how much of the plan is done and in progress
	 * (the same count and bar as the project's row and its Progress card, from `projectPlan`), each phase of its
	 * progress file with its steps and commits, then the spec's acceptance criteria, the last check the agent ran, and
	 * the agent's time. No phase is "the current one": an agent that hands work to others is in several at once.
	 * Read from what the project already reports (`progress`, `criteria`); nothing new is asked of the API.
	 */
	import { tallySteps } from "@yard/shared";
	import { Button, Icon, PlanBar, Status, type StatusTone } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { planWaits, projectPlan } from "./progress.ts";

	interface Props {
		container: ContainerDto;
		/** "Answer": the chat opens on the agent's question. */
		onanswer: () => void;
		/** Only the steps still open, waiting on a person, or done (the Plan tab's filter). */
		filter?: "all" | "open" | "needs" | "done";
		/** Only the steps whose text has this in it (the Plan tab's search). */
		query?: string;
		/** The plan alone, as the Plan tab shows it beside its own criteria: no rule above it, no criteria, check or time. */
		bare?: boolean;
	}

	let { container, onanswer, filter = "all", query = "", bare = false }: Props = $props();
	const narrowing = $derived(filter !== "all" || !!query.trim());
	/** Whether a step passes the filter and the search. */
	function shown(step: { text: string; status: string }): boolean {
		if (filter === "open" && step.status === "done") return false;
		if (filter === "needs" && step.status !== "blocked") return false;
		if (filter === "done" && step.status !== "done") return false;
		const wanted = query.trim().toLowerCase();
		return !wanted || step.text.toLowerCase().includes(wanted);
	}

	type Step = NonNullable<ContainerDto["progress"]>["phases"][number]["steps"][number];
	const progress = $derived(container.progress);
	const plan = $derived(projectPlan(container));
	const phases = $derived(plan?.source === "file" ? (progress?.phases ?? []) : []);
	const waiting = $derived(planWaits(container, plan));
	/** After the count: why nothing moves. */
	const held = $derived(!plan || plan.done === plan.total ? "" : waiting ? ", paused for your answer" : "");
	/** The phases with work under way, or waiting on an answer, are open; without any, the next one with steps left. */
	const busy = (list: Step[]) => list.some((step) => step.status === "in_progress" || step.status === "blocked");
	const next = $derived(phases.some((phase) => busy(phase.steps)) ? -1 : phases.findIndex((phase) => phase.steps.some((step) => step.status !== "done")));

	function phaseStatus(list: Step[]): { label: string; tone: StatusTone } {
		const tally = tallySteps(list);
		if (tally.done === tally.total) return { label: "Done", tone: "ok" };
		if (tally.blocked > 0) return { label: "Needs input", tone: "warn" };
		if (tally.active > 0) return { label: "Working", tone: "info" };
		return tally.done > 0 ? { label: "Partly done", tone: "neutral" } : { label: "Not started", tone: "neutral" };
	}

	const STEP_ICON = { done: "check-circle", in_progress: "loader", blocked: "alert", pending: "circle" } as const;
	const STEP_TONE = { done: "text-ok-text", in_progress: "text-info-text", blocked: "text-warn-text", pending: "text-(--text-2)" } as const;
	const STEP_WORD = { done: "Done", in_progress: "In progress", blocked: "Needs input", pending: "Not started" } as const;
	const criteria = $derived(container.criteria);
	const check = $derived(criteria.lastCheck);
	const commits = (shas: Record<string, string>) => Object.entries(shas).map(([repo, sha]) => `${repo} ${sha.slice(0, 7)}`).join(", ");
</script>

<div class={["flex min-w-0 flex-col", !bare && "border-t border-line pt-5"]} data-project-progress>
	<div class="grid w-full grid-cols-1 gap-6">
		<section class="flex min-w-0 flex-col gap-4" aria-labelledby="progress-plan">
			<div class="flex flex-col gap-2">
				<h3 id="progress-plan" class="m-0 text-h3 font-bold">Plan</h3>
				<p class="m-0 text-(length:--text-md)/(--lh)" data-progress-headline data-plan-steps={plan ? `${plan.done}/${plan.total}` : undefined} data-plan-active={plan?.active}>
					{#if !plan}
						No plan yet
					{:else if plan.done === plan.total}
						<strong>All {plan.total} {plan.unit} done</strong>.
					{:else}
						<strong>{plan.done} of {plan.total} {plan.unit} done</strong>{plan.active > 0 ? `, ${plan.active} in progress` : ""}{held}.
					{/if}
				</p>
				{#if plan}<PlanBar done={plan.done} active={plan.active} total={plan.total} unit={plan.unit} warn={waiting} legend />{/if}
				{#if progress?.lastAction}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Last: {progress.lastAction}{progress.updated ? `, ${relativeTime(progress.updated)}` : ""}</p>{/if}
			</div>

			{#if plan?.source === "plan"}
				<ol class="m-0 flex list-none flex-col rounded-(--r-3) border border-line bg-(--panel) px-4 py-2" data-plan-card data-plan-source="plan">
					{#each plan.steps.filter(shown) as step, i (i)}
						<li class="flex items-start gap-2 py-1 text-(length:--text-md)/(--lh)">
							<Icon name={STEP_ICON[step.status]} size={18} class="mt-0.5 flex-none {STEP_TONE[step.status]}" label={STEP_WORD[step.status]} />
							<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", step.status === "pending" && "text-(--text-2)"]}>{step.text}{#if step.status === "in_progress"}{" "}<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-info-text">In progress</span>{/if}</span>
						</li>
					{/each}
				</ol>
			{:else if !plan}
				<p class="m-0 rounded-(--r-3) border border-dashed border-line-strong p-4 text-(length:--text-md)/(--lh) text-(--text-2)">The agent writes its plan to the progress file when it starts work.</p>
			{/if}

			{#each phases as phase, p (p)}
				{@const steps = phase.steps.filter(shown)}
				{#if !narrowing || steps.length > 0}
				{@const status = phaseStatus(phase.steps)}
				{@const commit = phase.steps.findLast((step) => step.commit)?.commit}
				{@const tally = tallySteps(phase.steps)}
				<details class="group rounded-(--r-3) border border-line bg-(--panel)" open={narrowing || busy(phase.steps) || p === next} data-progress-phase={p + 1}>
					<summary class="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 [&::-webkit-details-marker]:hidden">
						<Icon name="chevron-right" size={16} class="flex-none text-(--text-2) transition-transform duration-150 group-open:rotate-90" />
						<span class="min-w-0 flex-1 font-bold">{phase.title ?? "Steps"}</span>
						{#if commit}<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{commit.slice(0, 7)}</span>{/if}
						<span class="flex-none text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)" data-phase-count>{tally.done}/{tally.total} done{tally.active > 0 ? `, ${tally.active} in progress` : ""}</span>
						<Status label={status.label} tone={status.tone} />
					</summary>
					<ol class="m-0 flex list-none flex-col border-t border-line px-2 py-2">
						{#each steps as step, s (s)}
							<li class={["flex flex-wrap items-start gap-x-2 gap-y-1 rounded-(--r-2) px-2 py-1", step.status === "blocked" && "bg-warn-bg"]} data-progress-step={step.status}>
								<Icon name={STEP_ICON[step.status]} size={18} class="mt-0.5 flex-none {STEP_TONE[step.status]}" label={STEP_WORD[step.status]} />
								<span class={["min-w-0 flex-1 basis-[240px] text-(length:--text-md)/(--lh) [overflow-wrap:anywhere]", step.status === "pending" && "text-(--text-2)"]}>
									{step.n ? `${step.n}. ` : ""}{step.text}
									{#if step.status === "in_progress"}<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-info-text">In progress</span>{/if}
									{#if step.note}<span class="block text-(length:--text-sm)/(--lh) text-(--text-2)">{step.note}</span>{/if}
								</span>
								{#if step.status === "blocked"}<Button variant="primary" size="sm" onclick={onanswer}>Answer</Button>{/if}
							</li>
						{/each}
					</ol>
				</details>
				{/if}
			{/each}
			{#if narrowing && plan && !plan.steps.some(shown)}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-plan-none>No step matches.</p>{/if}
		</section>

		{#if !bare}
		<aside class="grid grid-cols-1 gap-4 sm:grid-cols-2">
			<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4 sm:col-span-2" aria-labelledby="progress-criteria">
				<h3 id="progress-criteria" class="m-0 text-(length:--text-md)/(--lh) font-bold">Acceptance criteria</h3>
				{#if criteria.total === 0}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The spec has no acceptance criteria.</p>
				{:else}
					<p class="m-0 text-(length:--text-md)/(--lh)">{criteria.done} of {criteria.total} met</p>
					<ul class="m-0 flex list-none flex-col gap-2 p-0 text-(length:--text-sm)/(--lh)">
						{#each criteria.ticks as tick, i (i)}
							<li class="flex items-start gap-2"><Icon name="circle-check" size={16} class="mt-0.5 flex-none text-ok-text" label="Met" /><span>{tick.text}<span class="block text-(--text-2)">Checked {relativeTime(tick.tickedAt)}{Object.keys(tick.commits).length ? ` on ${commits(tick.commits)}` : ""}</span></span></li>
						{/each}
						{#each criteria.open as item, i (i)}
							<li class="flex items-start gap-2"><Icon name="circle" size={16} class="mt-0.5 flex-none text-(--text-2)" label="Open" /><span>{item.text}{#if item.reason}<span class="block text-(--text-2)">Open: {item.reason}</span>{/if}</span></li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" aria-labelledby="progress-check">
				<h3 id="progress-check" class="m-0 text-(length:--text-md)/(--lh) font-bold">Last check</h3>
				{#if check}
					<p class="m-0 break-all font-mono text-(length:--text-sm)/(--lh)">{check.command}</p>
					<Status label={check.ok ? "Passed" : `Failed, exit code ${check.exitCode}`} tone={check.ok ? "ok" : "danger"} class="self-start" />
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{relativeTime(check.at)}{Object.keys(check.commits).length ? `, on ${commits(check.commits)}` : ""}</p>
				{:else}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet. The agent records each check it runs with <span class="font-mono">yard check</span>.</p>
				{/if}
			</section>

			<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" aria-labelledby="progress-time">
				<h3 id="progress-time" class="m-0 text-(length:--text-md)/(--lh) font-bold">Time</h3>
				<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-(length:--text-sm)/(--lh)">
					<dt class="text-(--text-2)">Started</dt>
					<dd class="m-0">{relativeTime(container.createdAt)}</dd>
					<dt class="text-(--text-2)">Last change</dt>
					<dd class="m-0">{relativeTime(container.updatedAt)}</dd>
					<dt class="text-(--text-2)">Agent</dt>
					<dd class="m-0">{[container.agent.provider, container.agent.model, container.agent.effort].filter(Boolean).join(", ") || "Default"}</dd>
				</dl>
			</section>
		</aside>
		{/if}
	</div>
</div>
