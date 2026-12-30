<script lang="ts">
	/*
	 * "What it does" on an action's form: its steps in order, each marked Script only or Agent (or its kind), and a switch
	 * for an optional agent step that can be left out this time.
	 */
	import Toggle from "../Toggle.svelte";
	import ActionBadge, { type ActionBadgeKind } from "./ActionBadge.svelte";

	interface Props {
		steps: { id: string; name: string; badge: ActionBadgeKind; optional?: boolean; on?: boolean }[];
		disabled?: boolean;
		ontoggle?: (id: string, on: boolean) => void;
	}

	let { steps, disabled = false, ontoggle }: Props = $props();
</script>

<section class="flex min-w-0 flex-col p-card" data-action-step-list>
	<h3 class="m-0 flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-(length:--text-md)/(--lh) font-semibold">What it does<span class="text-(length:--text-sm)/(--lh) font-normal text-(--text-2)">{steps.length} {steps.length === 1 ? "step" : "steps"}</span></h3>
	<ol class="m-0 flex list-none flex-col gap-1 px-4 py-3">
		{#each steps as step, i (step.id)}
			<li class="flex min-w-0 flex-wrap items-center gap-2 py-1" data-action-step-item={step.id}>
				<span class={["min-w-0 flex-1 text-(length:--text-md)/(--lh)", step.optional && step.on === false && "text-(--text-2) line-through"]}>{i + 1} · {step.name}</span>
				<ActionBadge kind={step.badge} />
				{#if step.optional && ontoggle}<Toggle checked={step.on !== false} label={`Run "${step.name}" this time`} {disabled} onchange={(on) => ontoggle(step.id, on)} />{/if}
			</li>
		{/each}
	</ol>
</section>
