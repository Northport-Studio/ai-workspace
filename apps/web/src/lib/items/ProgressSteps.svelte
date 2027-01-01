<script lang="ts">
	/*
	 * The plan's phases and their steps (ported from `lib/container/ProjectProgress.svelte` to Pane's `.p-steps`, step
	 * W12): each phase with how far it is, each step done, under way, waiting on a person, or not started, with its note
	 * and commit. No phase is "the current one": an agent that hands work to others is in several at once.
	 */
	import { Icon, type IconName } from "@yard/shared/ui";
	import type { PlanPhase, StepStatus } from "./plan.svelte.ts";

	interface Props {
		phases: PlanPhase[];
		/** "Answer": a step waits on a person. */
		onanswer?: () => void;
	}

	let { phases, onanswer }: Props = $props();

	const MARK: Record<StepStatus, { icon: IconName; cls: string; label: string }> = {
		done: { icon: "circle-check", cls: "done", label: "Done" },
		in_progress: { icon: "loader-circle", cls: "running", label: "Under way" },
		blocked: { icon: "circle-alert", cls: "failed", label: "Needs input" },
		pending: { icon: "circle-dashed", cls: "pending", label: "Not started" },
	};
	const phaseWord = (p: PlanPhase) => (p.done === p.total ? "Done" : p.steps.some((s) => s.status === "blocked") ? "Needs input" : p.steps.some((s) => s.status === "in_progress") ? "Working" : p.done ? "Partly done" : "Not started");
</script>

<div class="phases" data-progress-steps>
	{#each phases as phase, i (i)}
		<section class="phase" data-plan-phase={i}>
			<header class="p-plan-head ph">
				<b>{phase.title}</b>
				<span class="p-c3">{phase.done} of {phase.total} · {phaseWord(phase)}</span>
			</header>
			<ol class="p-steps">
				{#each phase.steps as step, j (j)}
					{@const mark = MARK[step.status]}
					<li class={["p-step", mark.cls]} data-plan-step={step.status}>
						<span class="p-step-ic"><Icon name={mark.icon} class="p-i" label={mark.label} /></span>
						<div class="p-step-text">
							<div class="wrap">{step.text}</div>
							{#if step.note || step.commit}
								<div class="p-c3 sub">
									{#if step.note}{step.note}{/if}
									{#if step.commit}<span class="p-mono">{step.commit.slice(0, 7)}</span>{/if}
								</div>
							{/if}
							{#if step.status === "blocked" && onanswer}<button type="button" class="p-link answer" onclick={onanswer}>Answer</button>{/if}
						</div>
					</li>
				{/each}
			</ol>
		</section>
	{/each}
</div>

<style>
	.phases {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.ph {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
	}
	.ph b {
		color: var(--text);
		font-weight: 500;
	}
	.p-step-text > .wrap {
		white-space: normal;
	}
	.sub {
		display: flex;
		gap: var(--s2);
		font-size: var(--text-sm);
	}
	.answer {
		padding: 0;
		border: 0;
		background: none;
		font-size: var(--text-sm);
		cursor: pointer;
	}
</style>
