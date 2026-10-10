<script lang="ts">
	/*
	 * A flow's page: what it checks and how it is doing. "Run now" and "Edit steps" are in the title bar at every
	 * width; a run shows its steps as they finish. Under it: the notice when a linked file changed, the linked files,
	 * the steps, and the last run with the schedule. "Edit steps" opens the editor.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { Flow } from "@yard/shared/contract";
	import { Button, ChangedFilesNotice, ConfirmDialog, EmptyState, HistoryBars, Icon, IconButton, Menu, MenuDivider, MenuItem, Spinner, Status, StepRow, Tag } from "@yard/shared/ui";
	import { askAgentToCheck, changedFiles } from "#lib/monitors/changed.ts";
	import { stepSummary } from "#lib/monitors/flow-editor.svelte.ts";
	import { barTone, durationText, flowStatus, runStatus, scheduleLabel, stepStatus, stepTarget } from "#lib/monitors/format.ts";
	import LinkedFilesPanel from "#lib/monitors/LinkedFilesPanel.svelte";
	import MonitorsRow from "#lib/monitors/MonitorsRow.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { monitorUi } from "#lib/monitors/ui.svelte.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const shell = useShell();
	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const id = $derived(page.params.id ?? "");
	const store = $derived(monitorsOf(shell.workspace.id));
	const canEdit = $derived(shell.workspace.role !== "viewer");

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.useFlow(id));
	$effect(() => store.use(["flows", "environments"]));

	const flow = $derived(store.details.get(id) as Flow | null | undefined);
	const listed = $derived(store.flow(id));
	const live = $derived(store.live.get(id));
	const draft = $derived(!!flow && !flow.liveAt);
	const status = $derived(flow && !draft ? flowStatus(flow, !!live) : null);
	const env = $derived(store.environment(flow?.environmentId));
	// New commits to a linked file raise the notice: ask for its repositories to be fetched (throttled).
	$effect(() => {
		if (flow?.sources.length) untrack(() => store.checkLinkedFiles());
	});

	/** While a run is under way its steps come in one by one; otherwise the last run's. */
	const results = $derived(live ? live.steps : (store.lastSteps.get(id) ?? []));
	const steps = $derived(
		(flow?.steps ?? []).map((step, i) => {
			const r = results.find((s) => s.stepId === step.id) ?? results.find((s) => !s.stepId && s.index === i);
			return { step, status: r ? stepStatus(r.status) : live && i === results.length ? { label: "Running", tone: "info" as const } : null, time: r?.responseTimeMs != null ? durationText(r.responseTimeMs) : undefined };
		}),
	);
	const history = $derived((listed?.recent ?? []).map((r) => ({ tone: barTone(r.status), label: `${runStatus(r.status).label}, ${durationText(r.responseTimeMs)}, ${relativeTime(r.at)}` })));
	const failed = $derived((listed?.recent ?? []).filter((r) => r.status === "failed" || r.status === "timeout" || r.status === "error").length);
	const board = $derived.by(() => {
		const sheet = flow?.docId ? session.sheets?.byDoc(flow.docId) : undefined;
		return sheet ? { href: tabHref(base, sheet.id), label: `${session.sheets?.boardOf(sheet.id)?.name ?? "Board"}, tab ${tabName(sheet)}` } : null;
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
		try {
			const result = await store.runFlow(flow.id);
			if (result.status !== "passed") shell.toast(`${flow.name}: ${result.status === "inconclusive" ? "inconclusive, the runner could not tell" : "failed"}.`, result.status === "inconclusive" ? "default" : "error");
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
	<MonitorsRow {base} section="flows" back>
		{#if flow}
			<h1 class="m-0 min-w-0 flex-1 truncate text-body font-semibold sm:flex-none sm:max-w-[40%]" title={flow.name} data-flow-title>{flow.name}</h1>
			<span class="flex min-w-0 flex-none items-center gap-2 max-sm:hidden">
				<Tag>Flow</Tag>
				{#if draft}<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-hover px-2 text-small font-medium text-fg-muted" data-draft-word>Draft</span>{/if}
				{#if status}<span data-flow-status={status.label}><Status label={status.label} tone={status.tone} /></span>{/if}
			</span>
			<span class="ml-auto flex flex-none items-center gap-2" data-flow-actions>
				{#if canEdit}<Button variant="secondary" size="sm" href="{base}/monitors/flows/{id}/edit"><span class="max-[380px]:sr-only">Edit steps</span><Icon name="pencil" size={16} class="min-[381px]:hidden" /></Button>{/if}
				{#if canEdit}
					<Button variant={draft ? "secondary" : "primary"} size="sm" loading={!!live} disabled={!!live || !canRun} title={blocked.length ? `Needs ${blocked.join(", ")} first` : undefined} onclick={() => void run()}><Icon name="play" size={16} />Run now</Button>
				{/if}
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={18} /></IconButton>
			</span>
		{/if}
	</MonitorsRow>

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
			<div class="mx-auto flex w-full max-w-[1120px] flex-col gap-4 px-6 pb-16 pt-5 max-sm:px-4 max-sm:pt-4">
				<!-- A phone has no room for the state in the title bar. -->
				<div class="flex flex-wrap items-center gap-2 sm:hidden">
					<Tag>Flow</Tag>
					{#if draft}<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-hover px-2 text-small font-medium text-fg-muted">Draft</span>{/if}
					{#if status}<Status label={status.label} tone={status.tone} />{/if}
				</div>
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
				<div class="grid min-w-0 grid-cols-[minmax(0,1fr)_320px] items-start gap-4 max-lg:grid-cols-1">
					<div class="flex min-w-0 flex-col gap-4">
						<LinkedFilesPanel {store} kind="flow" {id} sources={flow.sources} {canEdit} toast={(text, tone) => shell.toast(text, tone)} />
						<section class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" aria-label="Steps" data-flow-steps data-flow-running={live ? "" : undefined}>
							<header class="flex min-h-12 items-center gap-2 border-b border-line bg-bg-subtle px-3 py-1.5">
								<h2 class="m-0 flex-1 text-body font-semibold">Steps <span class="font-normal text-fg-muted">{flow.steps.length}</span></h2>
								{#if live}<span class="flex items-center gap-2 text-small text-fg-muted" role="status"><Spinner size={14} />Running</span>{/if}
							</header>
							<div class="flex flex-col gap-2 p-3">
								{#each steps as item, i (item.step.id)}
									<div data-flow-step={i} data-step-state={item.status?.label ?? "none"}>
										<StepRow number={i + 1} method={item.step.method} target={stepTarget(item.step.url)} summary={[item.step.name, stepSummary(item.step)].filter(Boolean).join(". ")} status={item.status} time={item.time} />
									</div>
								{:else}
									<p class="m-0 text-small text-fg-muted">No steps yet. A step is one HTTP request with the checks its answer must pass. Edit steps to add the first.</p>
								{/each}
							</div>
						</section>
					</div>
					<aside class="flex min-w-0 flex-col gap-3 rounded-panel border border-line bg-surface p-4" aria-label="Runs and schedule" data-flow-summary>
						<h2 class="m-0 text-body font-semibold">Last runs</h2>
						{#if history.length}
							<div class="flex min-w-0 flex-wrap items-center gap-3"><HistoryBars bars={history} label="Last runs" height={18} /><span class="text-small text-fg-muted">{history.length} {history.length === 1 ? "run" : "runs"}, {failed ? `${failed} failed` : "none failed"}</span></div>
						{:else}
							<p class="m-0 text-small text-fg-muted">It has not run yet.</p>
						{/if}
						<dl class="m-0 flex flex-col text-small">
							<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2.5" data-flow-last-run>
								<dt class="flex-none text-fg-muted">Last run</dt>
								<dd class="m-0 min-w-0 text-right text-fg">
									{#if flow.lastRun}<a href="{base}/monitors/runs/{flow.lastRun.id}" class="text-fg underline">{relativeTime(flow.lastRun.startedAt)}, {durationText(flow.lastRun.durationMs)}</a>{:else}Never{/if}
								</dd>
							</div>
							<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2.5" data-flow-schedule>
								<dt class="flex-none text-fg-muted">Schedule</dt>
								<dd class="m-0 min-w-0 text-right text-fg">{scheduleLabel(flow.schedule)}{flow.schedule && !flow.active && !draft ? ", paused" : ""}{draft && flow.schedule ? ", once it is on" : ""}</dd>
							</div>
							<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2.5">
								<dt class="flex-none text-fg-muted">Environment</dt>
								<dd class="m-0 min-w-0 truncate text-right font-mono text-fg">{env?.name ?? "None"}</dd>
							</div>
							{#if !draft && flow.nextRunAt && flow.active}
								<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2.5">
									<dt class="flex-none text-fg-muted">Next run</dt>
									<dd class="m-0 min-w-0 text-right text-fg">{new Date(flow.nextRunAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</dd>
								</div>
							{/if}
							{#if board}
								<div class="flex min-w-0 items-baseline justify-between gap-4 border-t border-line py-2.5">
									<dt class="flex-none text-fg-muted">On board</dt>
									<dd class="m-0 min-w-0 truncate text-right"><a href={board.href} class="text-accent-text underline">{board.label}</a></dd>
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
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Flow" onclose={() => (moreAnchor = null)}>
		{#if canEdit && !draft && flow.schedule}
			<MenuItem onselect={() => void attempt(store.patchFlow(id, { active: !flow.active }), "The schedule did not change")}>{flow.active ? "Pause the schedule" : "Resume the schedule"}</MenuItem>
		{/if}
		{#if board}<MenuItem onselect={() => void goto(board.href)}>Go to the board</MenuItem>{/if}
		<MenuItem onselect={() => void goto(`${base}/monitors`)}>Back to Monitors</MenuItem>
		{#if canEdit}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>{draft ? "Delete draft…" : "Delete flow…"}</MenuItem>
		{/if}
	</Menu>
{/if}

{#if confirmDelete && flow}
	<ConfirmDialog title={`Delete "${flow.name}"?`} body="Its steps and every run go with it. Blocks of it on a board show it as missing." confirmLabel="Delete flow" tone="danger" onconfirm={() => void remove()} oncancel={() => (confirmDelete = false)} />
{/if}
