<script lang="ts">
	/* "What happens next" under the work composer in Goal mode: the four steps a goal goes through. */

	interface Props {
		/** The steps; left out, the four of every goal. */
		steps?: { title: string; text: string }[];
	}

	const STEPS = [
		{ title: "Decisions", text: "An interview, area by area: scale, stack, data, hosting, security, UI, testing, mobile. Each answer goes into the goal's doc." },
		{ title: "Projects", text: "The goal split into projects, each with its plan already written. You approve, edit or put off each one." },
		{ title: "Board", text: "Projects run side by side, up to the number you set. What needs you waits under For you to review." },
		{ title: "Until met", text: "It keeps planning and building, project after project, until every criterion of the goal is met." },
	];

	let { steps = STEPS }: Props = $props();
</script>

<section class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" aria-labelledby="goal-steps-title" data-goal-steps>
	<div class="flex min-h-11 flex-wrap items-center gap-2 border-b border-line py-1 pl-4 pr-2">
		<h2 id="goal-steps-title" class="m-0 text-body font-bold text-fg">What happens next</h2>
		<span class="ml-auto text-small text-fg-muted">Pause, steer or stop at any point</span>
	</div>
	<ol class="m-0 grid list-none grid-cols-4 gap-4 px-4 pb-3.5 pt-3 max-md:grid-cols-2 max-sm:grid-cols-1">
		{#each steps as step, index (step.title)}
			<li class="flex min-w-0 flex-col gap-1" data-goal-step={index + 1}>
				<span class="grid size-6 place-items-center rounded-full bg-accent-subtle text-small font-bold text-accent-text" aria-hidden="true">{index + 1}</span>
				<b class="text-body font-bold text-fg">{step.title}</b>
				<span class="text-small text-fg-muted">{step.text}</span>
			</li>
		{/each}
	</ol>
</section>
