<script lang="ts">
	/*
	 * Runs, as the prototype's `mod-broken`: the runs as Pane rows (result, run, who, time) and the picked run's log on
	 * the left; on the right Report broken, inline, for a failed run (What's wrong, Suggested fixes), or the run's
	 * numbers when it worked.
	 */
	import type { ModFix } from "@yard/shared/contract";
	import { EmptyState, Status } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import ReportBroken from "../ReportBroken.svelte";
	import Pane from "./Pane.svelte";
	import "./mod-page.css";
	import { clock, runLogLines, runResult } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";

	interface Props {
		model: ModPageState;
		onfix: (fix: ModFix) => void;
	}
	let { model, onfix }: Props = $props();
	const runs = $derived(model.runs);
	const run = $derived(model.run);
	const names = $derived([...new Set(runs?.runs.map((r) => r.name) ?? [])].slice(0, 4).join(" · "));
	const TONE = { done: "ok", failed: "danger", waiting: "info" } as const;
</script>

<div class="mod-cols wide">
	<div class="mod-col">
		<Pane title="Runs" note={names || undefined} data-mod-runs="">
			{#if !runs}
				<p class="mod-p dim">Loading…</p>
			{:else if !runs.runs.length}
				<EmptyState title="No runs yet" size="sm">Its actions and systems have not run. Runs show here with who ran them and how it went.</EmptyState>
			{:else}
				<ul class="p-list lined runs" aria-label="Runs">
					{#each runs.runs as r (r.id)}
						<li>
							<button type="button" class={["p-row tall run-row", r.id === model.selectedRun && "is-selected"]} aria-pressed={r.id === model.selectedRun} data-run={r.id} onclick={() => model.selectRun(r.id)}>
								<Status variant="icon" tone={TONE[r.status]} label={r.status} />
								<span class="p-row-main">
									<span class="p-row-title">{r.name}{r.trigger ? ` · ${r.trigger}` : ""}</span>
									<span class="p-row-sub">{r.byName ?? (r.by ? r.by : "Yard")} · {runResult(r)}</span>
								</span>
								<span class="p-row-meta p-mono">{clock(r.createdAt)}</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if runs.failedToday}<p class="mod-p danger">{plural(runs.failedToday, "failed run")} today.</p>{/if}
			{/if}
		</Pane>
		{#if run}
			<Pane title={`Run ${clock(run.createdAt)} · log`} note={run.tokens ? `${run.tokens} tokens` : "0 tokens"} data-run-log={run.id}>
				<pre class="p-codeblock run-log">{runLogLines(run).join("\n") || "No steps ran."}</pre>
			</Pane>
		{/if}
	</div>
	{#if model.report}
		<ReportBroken model={model.report} what={run ? `run ${clock(run.createdAt)}` : "the mod"} {onfix} />
	{:else if run}
		<div class="mod-col">
			<Pane title={run.status === "waiting" ? "Waiting" : run.status === "failed" ? "It failed" : "It worked"}>
				<div class="p-stats run-stats">
					<div class="p-stat"><span class="p-stat-value">{run.steps.length}</span><span class="p-stat-label">steps</span></div>
					<div class="p-stat"><span class="p-stat-value">{runResult(run)}</span><span class="p-stat-label">{run.status === "waiting" ? "for a person" : "took"}</span></div>
					<div class="p-stat"><span class="p-stat-value">{run.tokens}</span><span class="p-stat-label">tokens</span></div>
				</div>
				<p class="mod-p dim">Pick a failed run to see what went wrong, or use Report broken at the top for the whole mod.</p>
			</Pane>
		</div>
	{/if}
</div>

<style>
	.runs {
		max-height: 28rem;
		overflow: auto;
		margin: 0 calc(-1 * var(--s3));
		padding: 0;
		list-style: none;
	}
	.run-row {
		width: 100%;
		text-align: left;
	}
	.run-log {
		max-height: 20rem;
		overflow: auto;
		margin: 0;
		white-space: pre;
	}
	.run-stats {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
</style>
