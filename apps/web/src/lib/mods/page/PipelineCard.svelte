<script lang="ts">
	/*
	 * One pipeline of the mod (an action or a system), as the prototype's How it runs pane: what starts it, then its
	 * numbered steps, each with what it does and its kind (Script, HTTP, Event, AI, Cache, You); only an AI step spends
	 * tokens.
	 */
	import { Tag } from "@yard/shared/ui";
	import Pane from "./Pane.svelte";
	import { stepBadge, type Pipeline } from "./mod-page.ts";

	interface Props {
		pipeline: Pipeline;
	}
	let { pipeline }: Props = $props();
	const ai = $derived(pipeline.steps.some((s) => s.type === "ai"));
</script>

<Pane title={pipeline.label} note={`${pipeline.kind === "system" ? "system" : "action"} · ${ai ? "AI step spends tokens" : "0 tokens a run"}`} data-pipeline={pipeline.key}>
	{#snippet badge()}{#if pipeline.write}<Tag>Asks first</Tag>{/if}{/snippet}
	{#if pipeline.description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{pipeline.description}</p>{/if}
	<div class="flex flex-wrap gap-1.5 text-(length:--text-sm)/(--lh)">
		{#each pipeline.triggers as t (t)}<span class="rounded-(--r-2) bg-bg-subtle px-2 py-0.5 text-(--text-2)">{t}</span>{/each}
	</div>
	{#if pipeline.unreadable}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The steps in <code>{pipeline.file || "its steps file"}</code> could not be read here. See them on the mod.json tab.</p>
	{:else}
		<ol class="m-0 flex list-none flex-col p-0">
			{#each pipeline.steps as step, i (i)}
				<li class="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 border-t border-line py-2 first:border-t-0 sm:grid-cols-[1.5rem_10rem_minmax(0,1fr)_auto]" data-step-type={step.type}>
					<span class="flex size-6 items-center justify-center rounded-full bg-bg-subtle text-(length:--text-sm)/(--lh) text-(--text-2)">{i + 1}</span>
					<span class="truncate text-(length:--text-sm)/(--lh) font-semibold">{step.name}</span>
					<code class="col-start-2 min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2) sm:col-start-3" title={step.detail}>{step.detail}</code>
					<span class={["col-start-3 row-start-1 rounded-(--r-2) px-2 py-0.5 text-(length:--text-sm)/(--lh) sm:col-start-4", step.type === "ai" ? "bg-accent-subtle text-accent-text" : "bg-bg-subtle text-(--text-2)"]}>{stepBadge(step.type)}</span>
				</li>
			{/each}
		</ol>
	{/if}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Steps run as scripts, from <code>{pipeline.file}</code>. If a service refuses, the run shows Failed with its own message; nothing retries silently.</p>
</Pane>
