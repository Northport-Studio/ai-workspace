<!--
	One step of the flow editor's list (A58): Pane's `.p-pstep` with its type's `.p-kind` icon, its name and a line
	of what it does, its problems marked, and Move up, Move down and Remove at the end. Stateless.
-->
<script lang="ts">
	import type { FlowBundleStep } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import { stepSummary, stepTypeInfo } from "./flow-editor.svelte.ts";

	interface Props {
		step: FlowBundleStep;
		index: number;
		count: number;
		selected?: boolean;
		/** What `FlowBundle` found wrong with this step. */
		problems?: number;
		onselect: () => void;
		onmove: (to: number) => void;
		onremove: () => void;
	}

	let { step, index, count, selected = false, problems = 0, onselect, onmove, onremove }: Props = $props();
	const info = $derived(stepTypeInfo(step.type));
</script>

<!-- The card is a group; its press is the button that covers it, so the move and remove buttons are beside that button, not inside it. -->
<div class="p-pstep card" class:is-selected={selected} class:is-failed={problems > 0} role="group" aria-label="{step.name}, {info.label} step" data-flow-step={step.id}>
	<button type="button" class="pick" aria-pressed={selected} aria-label="{step.name}, {info.label} step" onclick={onselect}></button>
	<span class="p-kind {info.kind}"><Icon name={info.icon} size="sm" /></span>
	<span class="p-pstep-title">{step.name}<span class="p-c3">{info.label}</span>{#if step.alwaysRun}<span class="p-badge outline">Always runs</span>{/if}</span>
	<span class="p-pstep-sub" class:p-mono={step.type === "script" || step.type === "http"}>{stepSummary(step)}</span>
	<span class="p-pstep-res tools">
		{#if problems}<span class="err"><Icon name="triangle-alert" size="sm" />{problems}</span>{/if}
		<button type="button" class="p-ib sm" aria-label="Move {step.name} up" disabled={index === 0} onclick={(e) => { e.stopPropagation(); onmove(index - 1); }}><Icon name="arrow-up" size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label="Move {step.name} down" disabled={index === count - 1} onclick={(e) => { e.stopPropagation(); onmove(index + 1); }}><Icon name="arrow-down" size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label="Remove {step.name}" disabled={count <= 1} onclick={(e) => { e.stopPropagation(); onremove(); }}><Icon name="trash-2" size="sm" /></button>
	</span>
</div>

<style>
	.card {
		cursor: pointer;
	}
	.card:has(.pick:focus-visible) {
		box-shadow: var(--focus);
	}
	.pick {
		position: absolute;
		inset: 0;
		padding: 0;
		margin: 0;
		border: 0;
		border-radius: inherit;
		background: none;
		cursor: pointer;
		outline: none;
	}
	.tools {
		position: relative;
		z-index: 1;
		gap: 2px;
	}
	.err {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		margin-right: 4px;
		color: var(--danger-text);
	}
	.err :global(.p-i) {
		color: var(--danger);
	}
</style>
