<script lang="ts">
	/*
	 * A flow's page: how it is doing and why. The title bar has its name and state, "Edit steps", "Run now" and, when it
	 * fails, "Fix with an agent" (a project that reads the failing run). Under it: the last runs as a strip (picking one
	 * shows its steps), the steps of that run with what each answered, the response of the step that failed, the
	 * recent runs, then the linked files and the schedule. A run shows its steps as they finish.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import type { Flow, StepResult } from "@yard/shared/contract";
	import { Button, ChangedFilesNotice, ConfirmDialog, EmptyState, HistoryBars, Icon, IconButton, Menu, MenuDivider, MenuItem, Spinner, Status, StepRow } from "@yard/shared/ui";
	import { investigationHref } from "@yard/web/lib/workspace/investigations.ts";
	import { askAgentToCheck, changedFiles } from "@yard/web/lib/monitors/changed.ts";
	import { ChecksState, sinceText, stepAnswer } from "@yard/web/lib/monitors/checks.svelte.ts";
	import { FlowRunsState, runCounts, runLine, runTime } from "@yard/web/lib/monitors/flow-runs.svelte.ts";
	import { durationText, flowStatus, runStatus, scheduleLabel, schedulePhrase, stepStatus } from "@yard/web/lib/monitors/format.ts";
	import LinkedFilesPanel from "@yard/web/lib/monitors/LinkedFilesPanel.svelte";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { monitorUi } from "@yard/web/lib/monitors/ui.svelte.ts";
	import { sectionHref } from "@yard/web/lib/monitors/view.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { tabHref } from "@yard/web/lib/workspace/places.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const shell = useShell();
	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const id = $derived(params.id ?? "");
	const store = $derived(monitorsOf(shell.workspace.id));
	const canEdit = $derived(shell.workspace.role !== "viewer");
	const toast = (text: string, tone?: "error") => shell.toast(text, tone);
	/** "Fix with an agent" is the list's investigation, made from here. */
	const checks = $derived(
		new ChecksState(store, {
			toast,
			onInvestigation: async (made) => {
				await session.sheets?.load();
				await goto(investigationHref(base, made, session.sheets));
			},
		}),
	);
	const history = $derived(new FlowRunsState(id));

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.useFlow(id));
	$effect(() => store.use(["flows", "environments"]));

	const flow = $derived(store.details.get(id) as Flow | null | undefined);
	const listed = $derived(store.flow(id));
	const live = $derived(store.live.get(id));
	const draft = $derived(!!flow && !flow.liveAt);
	const status = $derived(flow && !draft ? flowStatus(flow, !!live) : null);
	const failing = $derived(status?.tone === "danger");
	/** Its own environment, else the workspace's default one: where it runs. */
	const env = $derived(flow ? checks.ownEnvironment(flow) : null);
	// New commits to a linked file raise the notice: ask for its repositories to be fetched (throttled).
	$effect(() => {
		if (flow?.sources.length) untrack(() => store.checkLinkedFiles());
	});
	// The runs are read again whenever another run finished.
	$effect(() => {
		const last = flow?.lastRun?.id ?? null;
		if (flow) untrack(() => void history.load(last));
	});

	/** The state in the title bar: since when it fails, when that is known. */
	const statusLine = $derived(status && failing && listed?.failingSince ? `Failing since ${sinceText(listed.failingSince)}` : status?.label);

	// ── The run the page is about ──────────────────────────────────────
	const picked = $derived(history.picked);
	const pickedLast = $derived(!history.pickedId);
	/** While a run is under way its steps come in one by one; a picked run's once read; else the last run's. */
	const results = $derived<StepResult[]>(live && pickedLast ? live.steps : pickedLast ? (store.lastSteps.get(id) ?? []) : (history.pickedSteps ?? []));
	const steps = $derived(
		(flow?.steps ?? []).map((step, i) => {
			const r = results.find((s) => s.stepId === step.id) ?? results.find((s) => !s.stepId && s.index === i);
			const running = !!live && pickedLast && !r && i === results.length;
			return {
				step,
				result: r,
				state: r ? stepStatus(r.status).label : running ? "Running" : "none",
				answer: running ? { label: "Running", tone: "info" as const } : r || results.length || flow?.lastRun ? stepAnswer(r, step) : null,
			};
		}),
	);
	/** The step that failed and what it answered. */
	const failedStep = $derived(steps.find((item) => item.result && (item.result.status === "failed" || item.result.status === "timeout" || item.result.status === "error")));
	const response = $derived.by(() => {
		const r = failedStep?.result;
		if (!r || (r.statusCode === null && !r.responseBody && !r.error)) return null;
		const head = [r.statusCode !== null ? String(r.statusCode) : (r.error ?? "No answer"), r.responseTimeMs !== null ? durationText(r.responseTimeMs) : ""].filter(Boolean).join(", ");
		return { number: steps.indexOf(failedStep!) + 1, head, body: r.responseBody };
	});

	const counts = $derived(runCounts(history.runs ?? []));
	const recent = $derived([...(history.runs ?? [])].reverse());
	let allRuns = $state(false);
	const shownRuns = $derived(allRuns ? recent : recent.slice(0, 5));
	const where = $derived([flow?.schedule ? schedulePhrase(flow.schedule) : "by hand", env?.name].filter(Boolean).join(", "));

	const placed = $derived.by(() => {
		const sheet = flow?.docId ? session.sheets?.byDoc(flow.docId) : undefined;
		return sheet ? { href: tabHref(base, sheet.id), label: sheet.id ? sheet.name : "Docs" } : null;
	});
	const project = $derived(flow?.containerId ? session.containers.find((c) => c.id === flow.containerId) : undefined);
	/** A draft that still needs values cannot run: it says which. */
	const blocked = $derived(draft && flow ? flow.missing : []);
	const canRun = $derived(canEdit && !!flow && flow.steps.length > 0 && blocked.length === 0);

	let moreAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);
	let confirming = $state(false);

	async function run() {
		if (!flow) return;
		history.pickedId = null;
		try {
			const result = await store.runFlow(flow.id);
			if (result.status !== "passed") shell.toast(`${flow.name}: ${result.status === "inconclusive" ? "inconclusive, the computer could not tell" : "failed"}.`, result.status === "inconclusive" ? "default" : "error");
		} catch (err) {
			shell.toast(`${flow.name} could not run: ${(err as Error).message}`, "error");
		}
	}

	const attempt = async (work: Promise<unknown>, failedText: string) => {
		try {
			await work;
		} catch (err) {
			shell.toast(`${failedText}: ${(err as Error).message}`, "error");
		}
	};

	async function stillCorrect() {
		confirming = true;
		await attempt(store.confirmSources("flow", id), "The notice was not cleared");
		confirming = false;
	}

	async function remove() {
		confirmDelete = false;
		try {
			await store.deleteFlow(id);
			void goto(`${base}/monitors`);
		} catch (err) {
			shell.toast((err as Error).message, "error");
		}
	}
</script>

<svelte:head><title>{flow?.name ?? "Flow"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="flow" data-flow-id={id} data-flow-draft={draft ? "" : undefined}>
	<header class="flex min-h-14 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-bg px-6 py-2 max-sm:px-4" data-monitors-row>
		<a href={sectionHref(base, "flows")} class="-ml-2 flex h-8 flex-none items-center gap-1.5 rounded-control px-2 text-small text-fg-muted no-underline hover:bg-surface-hover hover:text-fg" data-tip="Back to Monitors" data-monitors-back>
			<Icon name="arrow-left" size={16} /><span class="sr-only">Monitors</span>
		</a>
		{#if flow}
			<h1 class="m-0 min-w-0 flex-[0_1_auto] truncate text-h2 font-bold max-sm:basis-[calc(100%-3rem)] max-sm:whitespace-normal" title={flow.name} data-flow-title>{flow.name}</h1>
			<span class="flex min-w-0 flex-none items-center gap-2">
				{#if draft}<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-hover px-2 text-small font-medium text-fg-muted" data-draft-word>Draft</span>{/if}
				{#if status && statusLine}<span data-flow-status={status.label}><Status label={statusLine} tone={status.tone} variant="plain" /></span>{/if}
			</span>
			<span class="ml-auto flex flex-none flex-wrap items-center gap-2" data-flow-actions>
				{#if canEdit}<Button variant="secondary" href="{base}/monitors/flows/{id}/edit">Edit steps</Button>{/if}
				{#if canEdit}
					<Button variant={draft || failing ? "secondary" : "primary"} loading={!!live} disabled={!!live || !canRun} title={blocked.length ? `Needs ${blocked.join(", ")} first` : undefined} onclick={() => void run()}>Run now</Button>
				{/if}
				{#if canEdit && failing && listed}
					<span class="flex flex-none" data-check-investigate><Button variant="primary" loading={checks.investigating === id} disabled={checks.investigating !== null} data-tip="Starts a project that reads the failing run and the flow" onclick={() => void checks.investigate(listed)}>Fix with an agent</Button></span>
				{/if}
				<IconButton label="More monitor actions" variant="outline" haspopup="menu" expanded={!!moreAnchor} onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={16} /></IconButton>
			</span>
		{/if}
	</header>

	{#if flow === undefined}
		<div class="grid flex-1 place-items-center" role="status" data-flow-state="loading"><Spinner size={18} /></div>
	{:else if flow === null}
		<div class="grid flex-1 place-items-center p-6">
			<EmptyState title="This flow is gone" size="page">
				<span data-flow-state="gone">It was deleted, or it is not in this workspace.</span>
				{#snippet action()}<Button variant="secondary" href="{base}/monitors">Back to Monitors</Button>{/snippet}
			</EmptyState>
		</div>
	{:else}
		<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
			<div class="flex w-full max-w-[1064px] flex-col gap-5 px-6 pb-16 pt-6 max-sm:px-4 max-sm:pt-4">
				{#if draft}
					<section class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-panel border border-dashed border-line-strong bg-surface p-4" data-flow-draft-note>
						<p class="m-0 min-w-0 flex-1 text-body text-fg">
							<b class="font-semibold">This flow is a draft{project ? ` made in project ${project.title}` : ""}.</b>
							{#if blocked.length}
								It cannot run until it has {blocked.length === 1 ? "a value" : "values"} for <span class="font-mono text-small" data-flow-missing>{blocked.join(", ")}</span>.
							{:else}
								It does not run on its schedule or alert until {project ? "it is merged into the workspace" : "you turn it on"}. It can be run by hand.
							{/if}
						</p>
						{#if blocked.length}
							<Button variant="secondary" size="sm" onclick={() => monitorUi.openDraft("flow", id)}>Open</Button>
						{:else if canEdit && !project}
							<Button variant="primary" size="sm" loading={store.turningOn.has(id)} onclick={() => void attempt(store.turnOn("flow", id), "It was not turned on")}>Turn on</Button>
						{/if}
					</section>
				{/if}
				{#if !draft}
					<ChangedFilesNotice count={flow.changedCount} variant="page" files={changedFiles(flow.sources)} still={flow.health === "passing" ? "It still passes, so it may need no change." : flow.health === "failing" ? "It is failing: the change may be why." : undefined} {canEdit} busy={confirming} onask={() => askAgentToCheck(session, "flow", flow)} onconfirm={() => void stillCorrect()} />
				{/if}

				<section class="flex min-w-0 flex-col gap-3" aria-labelledby="flow-runs" data-flow-history>
					<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
						<h2 id="flow-runs" class="m-0 flex-1 text-h3 font-bold">{history.runs?.length ? history.summary : "Runs"}</h2>
						<span class="text-small text-fg-muted">{where}</span>
					</div>
					{#if history.runs === null}
						<p class="m-0 text-small text-fg-muted" role="status">Loading the runs.</p>
					{:else if history.runs.length}
						<HistoryBars variant="strip" bars={history.bars} label={history.summary} selected={history.runs.findIndex((r) => r.id === picked?.id)} onselect={(i) => void history.pick(i)} />
						<div class="flex justify-between text-small text-fg-muted" aria-hidden="true"><span>{runTime(history.runs[0]!.startedAt)}</span><span>{runTime(history.runs.at(-1)!.startedAt)}</span></div>
						<div class="flex flex-wrap gap-x-4 gap-y-1">
							{#if counts.passed}<Status label="{counts.passed} passed" tone="ok" variant="plain" />{/if}
							{#if counts.failed}<Status label={counts.failed} tone="danger" variant="plain" />{/if}
						</div>
					{:else}
						<p class="m-0 text-small text-fg-muted">It has not run yet.</p>
					{/if}
				</section>

				<section class="flex min-w-0 flex-col gap-3" aria-labelledby="flow-steps" data-flow-steps data-flow-running={live ? "" : undefined}>
					<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
						<h2 id="flow-steps" class="m-0 flex-1 text-h3 font-bold">{pickedLast ? "Steps in the last run" : `Steps in the run at ${picked ? runTime(picked.startedAt) : ""}`}</h2>
						{#if live && pickedLast}<span class="flex items-center gap-2 text-small text-fg-muted" role="status"><Spinner size={14} />Running</span>
						{:else}<span class="text-small text-fg-muted">{picked ? `${runTime(picked.startedAt)}, ` : ""}{flow.steps.length} {flow.steps.length === 1 ? "step" : "steps"}</span>{/if}
					</div>
					{#if steps.length}
						<div role="list" class="flex min-w-0 flex-col rounded-panel border border-line bg-surface">
							{#each steps as item, i (item.step.id)}
								<StepRow variant="result" number={i + 1} method={item.step.method} target={item.step.url} status={item.answer} data={{ "data-flow-step": String(i), "data-step-state": item.state }} />
							{/each}
						</div>
					{:else}
						<p class="m-0 text-small text-fg-muted">No steps yet. A step is one HTTP request with the checks its answer must pass. Edit steps to add the first.</p>
					{/if}
				</section>

				{#if response}
					<section class="flex min-w-0 flex-col gap-3" aria-labelledby="flow-response" data-flow-response>
						<h2 id="flow-response" class="m-0 text-h3 font-bold">Response of step {response.number}</h2>
						<div class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface">
							<div class="border-b border-line bg-bg-subtle px-3 py-1 font-mono text-small text-fg-muted">{response.head}</div>
							{#if response.body}<pre class="m-0 max-h-80 overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-small text-fg [overflow-wrap:anywhere]">{response.body}</pre>{/if}
						</div>
					</section>
				{/if}

				{#if recent.length}
					<section class="flex min-w-0 flex-col gap-3" aria-labelledby="flow-recent" data-flow-recent>
						<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
							<h2 id="flow-recent" class="m-0 flex-1 text-h3 font-bold">Recent runs</h2>
							<span class="text-small text-fg-muted">{flow.lastRun ? `Last ran ${runTime(flow.lastRun.startedAt)}` : ""}{flow.nextRunAt && flow.active && !draft ? `, next at ${runTime(flow.nextRunAt)}` : ""}</span>
						</div>
						<div class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface">
							<div role="list" class="flex min-w-0 flex-col divide-y divide-line">
								{#each shownRuns as item (item.id)}
									{@const word = runStatus(item.status)}
									<div role="listitem" class="grid min-h-10 min-w-0 grid-cols-[136px_120px_minmax(0,1fr)_64px_72px] items-center gap-3 py-1 pl-6 pr-3 text-small max-sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto] max-sm:pl-4" data-flow-run={item.id}>
										<span class="text-fg">{runTime(item.startedAt)}</span>
										<Status label={word.label} tone={word.tone} variant="plain" />
										<span class="min-w-0 truncate text-fg-muted max-sm:col-start-1 max-sm:col-end-3 max-sm:row-start-2">{runLine(item, flow.steps.length)}</span>
										<span class="text-right text-fg-muted max-sm:hidden">{durationText(item.durationMs)}</span>
										<span class="flex justify-end max-sm:col-start-3 max-sm:row-start-1 max-sm:row-end-3"><Button variant="secondary" href="{base}/monitors/runs/{item.id}" label="Open the run at {runTime(item.startedAt)}">Open</Button></span>
									</div>
								{/each}
							</div>
							{#if recent.length > 5}
								<div class="flex min-h-10 items-center justify-between gap-2 border-t border-line pl-6 pr-3 max-sm:pl-4">
									<span class="text-small text-fg-muted">{shownRuns.length} of {recent.length} runs</span>
									<Button variant="ghost" size="sm" onclick={() => (allRuns = !allRuns)}>{allRuns ? "Show fewer" : "Show all runs"}</Button>
								</div>
							{/if}
						</div>
					</section>
				{/if}

				<div class="grid min-w-0 grid-cols-[minmax(0,1fr)_320px] items-start gap-4 max-lg:grid-cols-1">
					<LinkedFilesPanel {store} kind="flow" {id} sources={flow.sources} {canEdit} toast={(text, tone) => shell.toast(text, tone)} />
					<aside class="flex min-w-0 flex-col gap-1 rounded-panel border border-line bg-surface px-4 py-3" aria-label="Schedule" data-flow-summary>
						<dl class="m-0 flex flex-col text-small">
							<div class="flex min-w-0 items-baseline justify-between gap-4 py-2" data-flow-last-run>
								<dt class="flex-none text-fg-muted">Last run</dt>
								<dd class="m-0 min-w-0 text-right text-fg">
									{#if flow.lastRun}<a href="{base}/monitors/runs/{flow.lastRun.id}" class="text-fg underline">{relativeTime(flow.lastRun.startedAt)}, {durationText(flow.lastRun.durationMs)}</a>{:else}Never{/if}
								</dd>
							</div>
							<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2" data-flow-schedule>
								<dt class="flex-none text-fg-muted">Schedule</dt>
								<dd class="m-0 min-w-0 text-right text-fg">{scheduleLabel(flow.schedule)}{flow.schedule && !flow.active && !draft ? ", paused" : ""}{draft && flow.schedule ? ", once it is on" : ""}</dd>
							</div>
							<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2">
								<dt class="flex-none text-fg-muted">Environment</dt>
								<dd class="m-0 min-w-0 truncate text-right font-mono text-fg">{env?.name ?? "None"}</dd>
							</div>
							{#if placed}
								<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2">
									<dt class="flex-none text-fg-muted">Block in</dt>
									<dd class="m-0 min-w-0 truncate text-right"><a href={placed.href} class="text-accent-text underline">{placed.label}</a></dd>
								</div>
							{/if}
						</dl>
					</aside>
				</div>
			</div>
		</div>
	{/if}
</div>

{#if moreAnchor && flow}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="More monitor actions" onclose={() => (moreAnchor = null)}>
		{#if canEdit && !draft && flow.schedule}
			<MenuItem onselect={() => void attempt(store.patchFlow(id, { active: !flow.active }), "The schedule did not change")}>{flow.active ? "Pause the schedule" : "Resume the schedule"}</MenuItem>
		{/if}
		{#if placed}<MenuItem onselect={() => void goto(placed.href)}>Go to its block</MenuItem>{/if}
		<MenuItem onselect={() => void goto(`${base}/monitors`)}>Back to Monitors</MenuItem>
		{#if canEdit}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>{draft ? "Delete draft…" : "Delete flow…"}</MenuItem>
		{/if}
	</Menu>
{/if}

{#if confirmDelete && flow}
	<ConfirmDialog title={`Delete "${flow.name}"?`} body="Its steps and every run go with it. Blocks of it in a doc or canvas show it as missing." confirmLabel="Delete flow" tone="danger" onconfirm={() => void remove()} oncancel={() => (confirmDelete = false)} />
{/if}
