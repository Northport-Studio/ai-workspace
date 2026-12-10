<script lang="ts">
	/* One run of a flow: its steps in order, and the answer of the step picked. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import type { FlowRunDetail } from "@yard/shared/contract";
	import { Button, EmptyState, JsonTree, RunTimeline, Spinner, Status } from "@yard/shared/ui";
	import { api, unwrap } from "@yard/web/lib/api.ts";
	import { durationText, runStatus } from "@yard/web/lib/monitors/format.ts";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import MonitorsRow from "@yard/web/lib/monitors/MonitorsRow.svelte";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const store = $derived(monitorsOf(shell.workspace.id));
	let run = $state.raw<FlowRunDetail | null>(null);
	let error = $state<string | null>(null);
	let selected = $state<number | null>(null);

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.use(["environments"]));
	$effect(() => {
		const id = params.id ?? "";
		untrack(async () => {
			run = null;
			error = null;
			try {
				const found = (await unwrap(api.GET("/v1/monitors/runs/{id}", { params: { path: { id } } }))) as FlowRunDetail;
				run = found;
				selected = found.steps.find((s) => s.status !== "passed" && s.status !== "skipped")?.index ?? found.steps[0]?.index ?? null;
				if (!store.details.has(found.flowId)) void store.loadFlow(found.flowId);
			} catch (err) {
				error = (err as { status?: number }).status === 404 ? "This run is gone: runs are kept for the days set under Alerts." : (err as Error).message;
			}
		});
	});

	const flow = $derived(run ? store.details.get(run.flowId) : null);
	const step = $derived(run?.steps.find((s) => s.index === selected) ?? null);
	const body = $derived.by(() => {
		const text = step?.responseBody;
		if (!text) return null;
		try {
			return { json: JSON.parse(text) as unknown };
		} catch {
			return { text };
		}
	});
	const TRIGGER = { schedule: "On schedule", manual: "By hand", webhook: "By webhook", agent: "By an agent" } as const;
</script>

<svelte:head><title>Run · {flow?.name ?? "Flow"} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="flow-run">
	<MonitorsRow {base} phone={viewport.phone} section="flows" back>
		{#if run}
			<h1 class="m-0 min-w-0 truncate text-body font-semibold">Run of {flow?.name ?? "a flow"}</h1>
			<span class="ml-auto flex-none"><Button variant="secondary" size="sm" href="{base}/monitors/flows/{run.flowId}">Open flow</Button></span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if error}
			<div class="p-6"><EmptyState title="Run not available" size="page">{error}</EmptyState></div>
		{:else if !run}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else}
			{@const word = runStatus(run.status)}
			<div class="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-6 p-6 max-lg:grid-cols-1 max-sm:p-4">
				<section class="flex min-w-0 flex-col gap-4">
					<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-small">
						<dt class="text-fg-muted">Result</dt>
						<dd class="m-0" data-run-status={run.status}><Status label={word.label} tone={word.tone} /></dd>
						<dt class="text-fg-muted">Started</dt>
						<dd class="m-0 text-fg">{new Date(run.startedAt).toLocaleString()}</dd>
						<dt class="text-fg-muted">Took</dt>
						<dd class="m-0 text-fg">{durationText(run.durationMs)}</dd>
						<dt class="text-fg-muted">Started by</dt>
						<dd class="m-0 text-fg">{TRIGGER[run.triggeredBy]}</dd>
						<dt class="text-fg-muted">Environment</dt>
						<dd class="m-0 font-mono text-fg">{store.environment(run.environmentId)?.name ?? "None"}</dd>
						{#if run.reason}
							<dt class="text-fg-muted">Why</dt>
							<dd class="m-0 text-fg">{run.reason === "runner_offline" ? "The computer was offline; this run does not count as downtime." : run.reason.replaceAll("_", " ")}</dd>
						{/if}
					</dl>
					<h2 class="m-0 text-body font-semibold">Steps</h2>
					{#if run.steps.length}
						<RunTimeline steps={run.steps} {selected} onselect={(i) => (selected = i)} />
					{:else}
						<p class="m-0 text-small text-fg-muted">No step ran.</p>
					{/if}
				</section>
				<section class="flex min-w-0 flex-col gap-3" aria-label="Answer">
					<h2 class="m-0 text-body font-semibold">{step ? `Answer of step ${step.index + 1}` : "Answer"}</h2>
					{#if step && body}
						{#if "json" in body}
							<div class="rounded-control border border-line bg-bg-subtle p-2"><JsonTree value={body.json} depth={2} /></div>
						{:else}
							<pre class="m-0 max-h-[60vh] overflow-auto rounded-control border border-line bg-bg-subtle p-2.5 font-mono text-small text-fg">{body.text}</pre>
						{/if}
					{:else}
						<p class="m-0 text-small text-fg-muted">{step ? "No body was kept for this step." : "Pick a step."}</p>
					{/if}
					{#if step?.responseHeaders}
						<details>
							<summary class="cursor-pointer text-small text-fg-muted">Headers</summary>
							<dl class="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-small">
								{#each Object.entries(step.responseHeaders) as [k, v] (k)}<dt class="text-fg-muted">{k}</dt><dd class="m-0 break-all text-fg">{v}</dd>{/each}
							</dl>
						</details>
					{/if}
				</section>
			</div>
		{/if}
	</div>
</div>
