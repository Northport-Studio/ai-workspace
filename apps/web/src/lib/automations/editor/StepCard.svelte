<!--
	One step of the flow editor's list (A58): Pane's `.p-pstep` with its type's `.p-kind` icon, its name and a line
	of what it does, its problems marked, how the last or test run went (`.p-pstep-res`, with the step's note under
	it) and its ⋯ menu (Run from this step, Open script, Duplicate, Move, Delete). Stateless.
-->
<script lang="ts">
	import type { FlowBundleStep } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import { stepSummary, stepTypeInfo, type StepResult } from "./flow-editor.svelte.ts";

	interface Props {
		step: FlowBundleStep;
		index: number;
		count: number;
		selected?: boolean;
		/** What `FlowBundle` found wrong with this step. */
		problems?: number;
		/** How it went in the last or the test run. */
		result?: StepResult | null;
		onselect: () => void;
		/** Opens the step's menu off this button. */
		onmenu: (anchor: HTMLElement) => void;
	}

	let { step, index, count, selected = false, problems = 0, result = null, onselect, onmenu }: Props = $props();
	const info = $derived(stepTypeInfo(step.type));
	const RESULT_ICON = { ok: "circle-check", warn: "triangle-alert", err: "circle-x", run: "loader-circle", skip: "skip-forward" } as const;
	const resClass = $derived(result ? (result.tone === "skip" ? "" : result.tone) : "");
</script>

<!-- The card is a group; its press is the button that covers it, so the ⋯ button is beside that button, not inside it. -->
<div class="p-pstep card" class:is-selected={selected} class:is-failed={problems > 0 || result?.tone === "err"} role="group" aria-label="Step {index + 1} of {count}: {step.name}, {info.label} step" data-flow-step={step.id} data-flow-result={result?.tone}>
	<button type="button" class="pick" aria-pressed={selected} aria-label="{step.name}, {info.label} step{result ? `: ${result.text}` : ''}" onclick={onselect}></button>
	<span class="p-kind {info.kind}"><Icon name={info.icon} size="sm" /></span>
	<span class="p-pstep-title">{step.name}<span class="p-c3">{info.label}</span>{#if step.alwaysRun}<span class="p-badge outline">Always runs</span>{/if}{#if step.retries}<span class="p-badge outline">Tries again</span>{/if}</span>
	<span class="p-pstep-sub" class:p-mono={step.type === "script" || step.type === "http"}>{stepSummary(step)}</span>
	<span class="p-pstep-res tools {resClass}">
		{#if problems}<span class="err"><Icon name="triangle-alert" size="sm" />{problems}</span>{/if}
		{#if result}<span class="res" class:p-c3={result.tone === "skip"}><Icon name={RESULT_ICON[result.tone]} size="sm" class={result.tone === "run" ? "spin" : ""} />{result.text}</span>{/if}
		<button type="button" class="p-ib sm" aria-label="{step.name}: actions" aria-haspopup="menu" onclick={(e) => { e.stopPropagation(); onmenu(e.currentTarget as HTMLElement); }} data-flow-step-more><Icon name="ellipsis" size="sm" /></button>
	</span>
	{#if result?.note}<span class="p-pstep-out" class:warn={result.tone === "warn" || result.tone === "err"} data-flow-note>{result.note}</span>{/if}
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
		gap: 4px;
	}
	.res {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.p-pstep-out {
		grid-column: 2 / -1;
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
	.res :global(.spin) {
		animation: spin 1s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.res :global(.spin) {
			animation: none;
		}
	}
</style>
