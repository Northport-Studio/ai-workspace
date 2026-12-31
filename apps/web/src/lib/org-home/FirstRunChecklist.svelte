<script lang="ts">
	/*
	 * The org home's first-run checklist (getting-started.md): this computer, a first project, an agent, people. Each
	 * row has its one action; the next one to do is the primary button. Stateless: the steps come from
	 * `firstRunSteps`, and "New project" is the page's dialog (`onnew`).
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import { nextFirstRunStep, type FirstRunStep } from "./org-home.ts";

	interface Props {
		steps: FirstRunStep[];
		onnew: () => void;
	}

	let { steps, onnew }: Props = $props();

	const next = $derived(nextFirstRunStep(steps));
	const done = $derived(steps.filter((s) => s.done).length);
</script>

<section class="p-card" aria-label="Get started" data-home-checklist>
	<div class="p-card-head"><Icon name="list-checks" class="p-i" />Get started<span class="p-c3">{done} of {steps.length} done · no GitHub, hosting or cloud needed</span></div>
	<div class="p-list lined">
		{#each steps as step (step.id)}
			{@const primary = next?.id === step.id}
			<div class="p-row tall" data-checklist-step={step.id} data-done={step.done ? "true" : "false"}>
				<Icon name={step.done ? "circle-check" : "circle-dashed"} class={step.done ? "p-i p-t-success" : "p-i p-c3"} />
				<div class="p-row-main">
					<span class="p-row-title">{step.label}{#if step.optional}<span class="p-c3"> · optional</span>{/if}</span>
					<span class="p-row-sub">{step.detail}</span>
				</div>
				{#if !step.done}
					{#if step.href}
						<Button size="sm" variant={primary ? "primary" : "secondary"} href={step.href}>{step.action}</Button>
					{:else}
						<Button size="sm" variant={primary ? "primary" : "secondary"} icon="plus" onclick={onnew}>{step.action}</Button>
					{/if}
				{/if}
			</div>
		{/each}
	</div>
</section>
