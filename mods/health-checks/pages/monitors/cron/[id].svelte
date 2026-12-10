<script lang="ts">
	/* A cron monitor: its executions, runtime, ping URL and schedule. */
	import { onDestroy, untrack } from "svelte";
	import { copyText } from "@yard/web/lib/format/nav.ts";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Button, ChangedFilesNotice, ConfirmDialog, EmptyState, HistoryBars, Icon, IconButton, LineChart, Menu, MenuDivider, MenuItem, PingUrl, Spinner, Status } from "@yard/shared/ui";
	import { askAgentToCheck, changedFiles } from "@yard/web/lib/monitors/changed.ts";
	import { lastRanLine } from "@yard/web/lib/monitors/draft-text.ts";
	import LinkedFilesPanel from "@yard/web/lib/monitors/LinkedFilesPanel.svelte";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { monitorUi } from "@yard/web/lib/monitors/ui.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { CronDetailState } from "@yard/web/lib/monitors/cron-detail.svelte.ts";
	import { barTone, cronStatus, durationText, scheduleLabel } from "@yard/web/lib/monitors/format.ts";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import MonitorsRow from "@yard/web/lib/monitors/MonitorsRow.svelte";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const canEdit = $derived(shell.workspace.role !== "viewer");
	let detail = $state.raw<CronDetailState | null>(null);
	$effect(() => {
		const id = params.id ?? "";
		const ws = shell.workspace.id;
		untrack(() => {
			detail?.destroy();
			detail = new CronDetailState(ws, id, (text, tone) => shell.toast(text, tone));
		});
	});
	onDestroy(() => detail?.destroy());
	$effect(() => untrack(() => shell.setView("monitors")));

	const monitor = $derived(detail?.monitor ?? null);
	// Its linked files and whether it is a draft come from the workspace's list, which follows every change.
	const session = useSession();
	const store = $derived(monitorsOf(shell.workspace.id));
	$effect(() => store.use(["cron"]));
	const listed = $derived(store.cron.find((c) => c.id === params.id) ?? monitor);
	const draft = $derived(!!listed && !listed.liveAt);
	$effect(() => {
		if (listed?.sources.length) untrack(() => store.checkLinkedFiles());
	});
	const status = $derived(monitor && !draft ? cronStatus(monitor.active ? monitor.status : "paused") : null);
	const done = $derived([...(detail?.executions ?? [])].reverse());
	const durations = $derived(done.filter((e) => e.durationMs !== null));
	const median = $derived.by(() => {
		const sorted = durations.map((e) => e.durationMs!).sort((a, b) => a - b);
		return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
	});
	const counts = $derived.by(() => {
		const ok = done.filter((e) => e.status === "succeeded" && !e.slow).length;
		const slow = done.filter((e) => e.slow).length;
		const failed = done.filter((e) => e.status === "failed" || e.status === "stuck").length;
		return [`${ok} on time`, slow ? `${slow} slow` : "", failed ? `${failed} failed` : ""].filter(Boolean).join(", ");
	});
	const EXEC = { running: { label: "Running", tone: "info" }, succeeded: { label: "Completed", tone: "ok" }, failed: { label: "Failed", tone: "danger" }, stuck: { label: "Stuck", tone: "danger" } } as const;
	let moreAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);

	async function copy(text: string, what: string) {
		if (await copyText(text)) shell.toast(`${what} copied.`);
		else shell.toast("The clipboard is not available here; select the text instead.", "error");
	}
	async function remove() {
		confirmDelete = false;
		if (await detail?.remove()) void goto(`${base}/monitors?section=cron`);
	}
</script>

<svelte:head><title>{monitor?.name ?? "Cron monitor"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="cron-monitor">
	<MonitorsRow {base} phone={viewport.phone} section="cron" back>
		{#if monitor}
			<h1 class="m-0 min-w-0 truncate text-body font-semibold">{monitor.name}</h1>
			{#if draft}<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-hover px-2 text-small font-medium text-fg-muted" data-draft-word>Draft</span>{/if}
			{#if status}<span class="flex-none max-sm:hidden" data-cron-status={status.label}><Status label={status.label} tone={status.tone} /></span>{/if}
			<span class="ml-auto flex flex-none items-center gap-2">
				{#if draft}
					<Button variant="secondary" size="sm" onclick={() => monitorUi.openDraft("cron", monitor.id)}>Open draft</Button>
				{:else if canEdit}<Button variant="secondary" size="sm" onclick={() => detail?.patch({ active: !monitor.active })}>{monitor.active ? "Pause" : "Resume"}</Button>{/if}
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={18} /></IconButton>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if !detail || detail.loading}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if !monitor}
			<div class="p-6"><EmptyState title={detail.missing ? "This cron monitor is gone" : "The cron monitor could not be read"} size="page">{detail.missing ? "It was deleted, or it is not in this workspace." : "Try again in a moment."}</EmptyState></div>
		{:else}
			<div class="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)_380px] gap-6 p-6 max-lg:grid-cols-1 max-sm:p-4">
				<div class="flex min-w-0 flex-col gap-6">
					{#if listed && !draft}
						<ChangedFilesNotice count={listed.changedCount} variant="page" files={changedFiles(listed.sources)} {canEdit} onask={() => askAgentToCheck(session, "cron", listed)} onconfirm={() => void store.confirmSources("cron", listed.id).catch((err: Error) => shell.toast(err.message, "error"))} />
					{/if}
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4">
						<div class="flex flex-wrap items-baseline justify-between gap-2">
							<h2 class="m-0 text-h3 font-semibold">Last {done.length || ""} executions</h2>
							<span class="text-small text-fg-muted">{counts || "None yet"}</span>
						</div>
						{#if done.length}
							<HistoryBars bars={done.map((e) => ({ tone: e.slow && e.status === "succeeded" ? "warn" : barTone(e.status), label: `${EXEC[e.status].label}${e.slow ? ", slow" : ""}, ${durationText(e.durationMs)}, ${relativeTime(e.startedAt ?? e.finishedAt)}` }))} label="Executions" height={28} class="flex-wrap" />
						{:else}
							<p class="m-0 text-small text-fg-muted">No execution yet. The first ping to the URL on the right starts the record.</p>
						{/if}
					</section>
					{#if durations.length > 1}
						<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4">
							<div class="flex flex-wrap items-baseline justify-between gap-2">
								<h2 class="m-0 text-h3 font-semibold">Runtime</h2>
								<span class="text-small text-fg-muted">Median {durationText(median)}. Runs well above it are flagged slow.</span>
							</div>
							<LineChart labels={durations.map((e) => (e.startedAt ? new Date(e.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""))} series={[{ name: "Runtime", values: durations.map((e) => e.durationMs) }]} label="Runtime of each execution" format={(v) => durationText(v)} marked={durations.flatMap((e, i) => (e.slow ? [i] : []))} markedLabel="slow" />
						</section>
					{/if}
					<section class="flex flex-col gap-2">
						<h2 class="m-0 text-h3 font-semibold">Recent executions</h2>
						{#if detail.executions.length}
							<div class="overflow-x-auto">
								<table class="w-full border-collapse text-small">
									<thead><tr class="text-left text-fg-muted"><th scope="col" class="border-b border-line px-3 py-2 font-medium">Started</th><th scope="col" class="border-b border-line px-3 py-2 font-medium">Status</th><th scope="col" class="border-b border-line px-3 py-2 font-medium">Duration</th></tr></thead>
									<tbody>
										{#each detail.executions.slice(0, 30) as e (e.id)}
											<tr>
												<td class="border-b border-line px-3 py-2.5 text-fg">{e.startedAt ? new Date(e.startedAt).toLocaleString() : "No start ping"}</td>
												<td class="border-b border-line px-3 py-2.5"><Status label={`${EXEC[e.status].label}${e.slow ? ", slow" : ""}`} tone={e.slow && e.status === "succeeded" ? "warn" : EXEC[e.status].tone} /></td>
												<td class="border-b border-line px-3 py-2.5 text-fg">{durationText(e.durationMs)}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{:else}
							<p class="m-0 text-small text-fg-muted">None yet.</p>
						{/if}
					</section>
					{#if detail.pings.length}
						<section class="flex flex-col gap-2">
							<h2 class="m-0 text-h3 font-semibold">Pings</h2>
							<ul class="m-0 flex list-none flex-col p-0">
								{#each detail.pings.slice(0, 30) as ping (ping.id)}
									<li class="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line py-2 text-small">
										<span class="w-24 font-medium text-fg">{ping.kind === "start" ? "Start" : ping.kind === "fail" ? "Failure" : "Success"}</span>
										<span class="text-fg">{new Date(ping.receivedAt).toLocaleString()}</span>
										{#if ping.durationMs !== null}<span class="text-fg-muted">took {durationText(ping.durationMs)}</span>{/if}
										{#if ping.payload}<code class="min-w-0 flex-1 truncate font-mono text-fg-muted">{ping.payload}</code>{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				</div>
				<aside class="flex min-w-0 flex-col gap-6">
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4">
						<h2 class="m-0 text-h3 font-semibold">Ping URL</h2>
						<p class="m-0 text-small text-fg-muted">Call it from the job when it ends well. Add <code class="font-mono">/start</code> when it begins, to measure how long it takes, and <code class="font-mono">/fail</code> when it fails.</p>
						<PingUrl url={monitor.pingUrl} schedule={monitor.schedule} oncopy={copy} />
					</section>
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4">
						<h2 class="m-0 text-h3 font-semibold">Schedule</h2>
						<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-small">
							<dt class="text-fg-muted">Expected</dt><dd class="m-0 text-fg">{scheduleLabel(monitor.schedule)}</dd>
							<dt class="text-fg-muted">Time zone</dt><dd class="m-0 text-fg">{monitor.timezone}</dd>
							<dt class="text-fg-muted">Grace period</dt><dd class="m-0 text-fg">{durationText(monitor.graceSeconds * 1000)}</dd>
							<dt class="text-fg-muted">Max runtime</dt><dd class="m-0 text-fg">{monitor.maxRuntimeSeconds ? `${durationText(monitor.maxRuntimeSeconds * 1000)}, then stuck` : "None"}</dd>
							<dt class="text-fg-muted">Last run</dt><dd class="m-0 text-fg" data-cron-last-run>{draft ? "A draft does not run" : lastRanLine(monitor.lastPingAt, monitor.lastDurationMs).replace(/^Last ran /, "")}</dd>
							<dt class="text-fg-muted">Next expected</dt><dd class="m-0 text-fg">{monitor.nextExpectedAt ? new Date(monitor.nextExpectedAt).toLocaleString() : "None"}</dd>
							<dt class="text-fg-muted">Alerts</dt><dd class="m-0 text-fg">{monitor.alerts.enabled ? `After ${monitor.alerts.failThreshold} ${monitor.alerts.failThreshold === 1 ? "miss" : "misses"}` : "Off"}</dd>
						</dl>
					</section>
					{#if listed}<LinkedFilesPanel {store} kind="cron" id={listed.id} sources={listed.sources} {canEdit} toast={(text, tone) => shell.toast(text, tone)} />{/if}
				</aside>
			</div>
		{/if}
	</div>
</div>

{#if moreAnchor && monitor}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Cron monitor" onclose={() => (moreAnchor = null)}>
		{#if canEdit}
			<MenuItem onselect={() => detail?.patch({ rotatePingToken: true })}>New ping URL</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>Delete cron monitor…</MenuItem>
		{:else}
			<MenuItem onselect={() => void goto(`${base}/monitors?section=cron`)}>Back to cron monitors</MenuItem>
		{/if}
	</Menu>
{/if}
{#if confirmDelete && monitor}
	<ConfirmDialog title={`Delete "${monitor.name}"?`} body="Its pings and executions go with it, and its ping URL stops answering." confirmLabel="Delete cron monitor" tone="danger" onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
