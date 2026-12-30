<script lang="ts">
	/*
	 * The item's plan: the agent's steps as they go (`p-steps`), and how many of its done criteria are met. Approving a
	 * plan and asking for changes happen in the conversation, where the agent asks.
	 */
	import { EmptyState, Icon, type IconName } from "@yard/shared/ui";
	import type { ItemContainer } from "./item.svelte.ts";

	interface Props {
		container: ItemContainer | null;
	}

	let { container }: Props = $props();

	const STEP: Record<string, { icon: IconName; cls: string; label: string }> = {
		completed: { icon: "circle-check", cls: "done", label: "Done" },
		in_progress: { icon: "loader-circle", cls: "running", label: "Under way" },
		pending: { icon: "circle-dashed", cls: "", label: "Not started" },
	};

	const steps = $derived(container?.plan ?? []);
	const criteria = $derived(container?.criteria ?? null);
</script>

<div class="plan" data-item-plan>
	{#if !steps.length}
		<EmptyState title="No plan yet" icon="list-checks">When an agent starts with “Plan first”, its plan shows here for you to approve.</EmptyState>
	{:else}
		{#if criteria && criteria.total}
			<p class="p-c2 sum"><Icon name="circle-check" class="p-i" /> {criteria.done} of {criteria.total} done criteria met</p>
		{/if}
		<ol class="p-steps">
			{#each steps as step, i (i)}
				{@const mark = STEP[step.status] ?? STEP.pending!}
				<li class={["p-step", mark.cls]} data-plan-step={step.status}>
					<span class="p-step-ic"><Icon name={mark.icon} class="p-i" label={mark.label} /></span>
					<div class="p-step-text"><div>{step.text}</div></div>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.plan {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		max-width: 760px;
		padding: var(--s3);
	}
	.sum {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
	}
</style>
