<script lang="ts">
	/*
	 * One pipeline of the mod (an action or a system), as the prototype's How it runs pane: what starts it, then its
	 * numbered steps, each with what it does and its kind (Script, HTTP, Event, AI, Cache, You); only an AI step spends
	 * tokens.
	 */
	import { Badge } from "@yard/shared/ui";
	import Pane from "./Pane.svelte";
	import { stepBadge, type Pipeline } from "./mod-page.ts";
	import "./mod-page.css";

	interface Props {
		pipeline: Pipeline;
	}
	let { pipeline }: Props = $props();
	const ai = $derived(pipeline.steps.some((s) => s.type === "ai"));
</script>

<Pane title={pipeline.label} note={`${pipeline.kind === "system" ? "system" : "action"} · ${ai ? "AI step spends tokens" : "0 tokens a run"}`} data-pipeline={pipeline.key}>
	{#snippet badge()}{#if pipeline.write}<Badge tone="warning">Asks first</Badge>{/if}{/snippet}
	{#if pipeline.description}<p class="mod-p dim">{pipeline.description}</p>{/if}
	<div class="triggers">
		{#each pipeline.triggers as t (t)}<span class="mod-chip">{t}</span>{/each}
	</div>
	{#if pipeline.unreadable}
		<p class="mod-p dim">The steps in <code>{pipeline.file || "its steps file"}</code> could not be read here. See them on the mod.json tab.</p>
	{:else}
		<ol class="mod-lines">
			{#each pipeline.steps as step, i (i)}
				<li class="step" data-step-type={step.type}>
					<span class="step-n">{i + 1}</span>
					<b class="p-ell step-name">{step.name}</b>
					<code class="p-ell step-detail" title={step.detail}>{step.detail}</code>
					<Badge tone={step.type === "ai" ? "accent" : "neutral"}>{stepBadge(step.type)}</Badge>
				</li>
			{/each}
		</ol>
	{/if}
	<p class="mod-p dim">Steps run as scripts, from <code>{pipeline.file}</code>. If a service refuses, the run shows Failed with its own message; nothing retries silently.</p>
</Pane>

<style>
	.triggers {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
	}
	.step {
		flex-wrap: nowrap;
	}
	.step-n {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--panel);
		color: var(--text-2);
	}
	.step-name {
		flex: none;
		width: 10rem;
	}
	.step-detail {
		flex: 1;
		min-width: 0;
		color: var(--text-2);
	}
</style>
