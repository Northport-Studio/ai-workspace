<script lang="ts">
	/*
	 * Runs, as the prototype's `mod-broken`: the runs (time, run, who, result) and the picked run's log on the left;
	 * on the right Report broken, inline, for a failed run (What's wrong, Suggested fixes), or the run's numbers when
	 * it worked.
	 */
	import type { ModFix } from "@yard/shared/contract";
	import { EmptyState, Status } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import ReportBroken from "../ReportBroken.svelte";
	import Pane from "./Pane.svelte";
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

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="Runs" note={names || undefined} data-mod-runs="">
			{#if !runs}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
			{:else if !runs.runs.length}
				<EmptyState title="No runs yet">Its actions and systems have not run. Runs show here with who ran them and how it went.</EmptyState>
			{:else}
				<div class="max-h-[28rem] overflow-auto">
					<table class="w-full border-collapse text-(length:--text-sm)/(--lh)">
						<thead class="sticky top-0 bg-bg"><tr class="text-left text-(--text-2)"><th class="py-1 pr-3 font-normal">Time</th><th class="py-1 pr-3 font-normal">Run</th><th class="py-1 pr-3 font-normal">Who</th><th class="py-1 font-normal">Result</th></tr></thead>
						<tbody>
							{#each runs.runs as r (r.id)}
								<tr class={["border-t border-line", r.id === model.selectedRun ? "bg-accent-subtle" : "hover:bg-(--hover)"]} data-run={r.id}>
									<td class="py-1.5 pr-3 font-mono">{clock(r.createdAt)}</td>
									<td class="py-1.5 pr-3"><button type="button" class="truncate text-left" aria-pressed={r.id === model.selectedRun} onclick={() => model.selectRun(r.id)}>{r.name}{r.trigger ? ` · ${r.trigger}` : ""}</button></td>
									<td class="py-1.5 pr-3">{r.byName ?? (r.by ? r.by : "Yard")}</td>
									<td class="py-1.5"><span class="flex items-center gap-1.5"><Status variant="icon" tone={TONE[r.status]} label={r.status} />{runResult(r)}</span></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if runs.failedToday}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text">{plural(runs.failedToday, "failed run")} today.</p>{/if}
			{/if}
		</Pane>
		{#if run}
			<Pane title={`Run ${clock(run.createdAt)} · log`} note={run.tokens ? `${run.tokens} tokens` : "0 tokens"} data-run-log={run.id}>
				<pre class="m-0 max-h-80 overflow-auto rounded-(--r-2) bg-bg-subtle p-3 font-mono text-(length:--text-sm)/(--lh)">{runLogLines(run).join("\n") || "No steps ran."}</pre>
			</Pane>
		{/if}
	</div>
	{#if model.report}
		<ReportBroken model={model.report} what={run ? `run ${clock(run.createdAt)}` : "the mod"} {onfix} />
	{:else if run}
		<div class="flex min-w-0 flex-col gap-4">
			<Pane title={run.status === "waiting" ? "Waiting" : "It worked"}>
				<div class="grid grid-cols-3 gap-3 text-(length:--text-sm)/(--lh)">
					<div class="flex flex-col"><span class="text-h3 font-bold">{run.steps.length}</span><span class="text-(--text-2)">steps</span></div>
					<div class="flex flex-col"><span class="text-h3 font-bold">{runResult(run)}</span><span class="text-(--text-2)">{run.status === "waiting" ? "for a person" : "took"}</span></div>
					<div class="flex flex-col"><span class="text-h3 font-bold">{run.tokens}</span><span class="text-(--text-2)">tokens</span></div>
				</div>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Pick a failed run to see what went wrong, or use Report broken at the top for the whole mod.</p>
			</Pane>
		</div>
	{/if}
</div>
