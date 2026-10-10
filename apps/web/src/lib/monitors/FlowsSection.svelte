<script lang="ts">
	import type { FlowListItem } from "@yard/shared/contract";
	import { Button, EmptyState, HistoryBars, Icon, Segmented, Sparkline, Status } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { barTone, durationText, flowStatus, runStatus, scheduleLabel } from "./format.ts";
	import type { MonitorsViewState } from "./view.svelte.ts";

	interface Props {
		view: MonitorsViewState;
		base: string;
		canEdit: boolean;
		onrun: (flow: FlowListItem) => void;
		onresume: (flow: FlowListItem) => void;
	}

	let { view, base, canEdit, onrun, onresume }: Props = $props();

	const store = $derived(view.store);
	const failing = (f: FlowListItem) => flowStatus(f).tone === "danger";
	const paused = (f: FlowListItem) => !!f.schedule && !f.active;
	const flows = $derived(
		store.flows
			.filter((f) => (view.filter === "failing" ? failing(f) : view.filter === "paused" ? paused(f) : true))
			.filter((f) => !view.query.trim() || f.name.toLowerCase().includes(view.query.trim().toLowerCase())),
	);
	const envName = (id: string | null) => store.environment(id)?.name ?? "None";
	const summary = (f: FlowListItem) => {
		const parts = [`${f.stepCount} ${f.stepCount === 1 ? "step" : "steps"}`];
		if (f.alerts.enabled && f.schedule) parts.push(`alerts after ${f.alerts.failThreshold} ${f.alerts.failThreshold === 1 ? "failure" : "failures"}`);
		return parts.join(", ");
	};
	const bars = (f: FlowListItem) => f.recent.map((r) => ({ tone: barTone(r.status), label: `${runStatus(r.status).label}, ${durationText(r.responseTimeMs)}, ${relativeTime(r.at)}` }));
	const times = (f: FlowListItem) => f.recent.map((r) => r.responseTimeMs).filter((v): v is number => v !== null);
	const href = (f: FlowListItem) => `${base}/monitors/flows/${f.id}`;
</script>

<div class="flex flex-col gap-4" data-monitors-flows>
	<div class="flex flex-wrap items-center gap-3">
		<label class="flex h-10 min-w-0 max-w-[320px] flex-1 items-center gap-2 rounded-control border border-gray-9 bg-surface px-3 max-sm:max-w-none">
			<Icon name="search" size={16} class="flex-none text-fg-muted" />
			<input class="h-full min-w-0 flex-1 border-none bg-transparent text-body text-fg placeholder:text-fg-muted" type="search" placeholder="Find a flow" aria-label="Find a flow" value={view.query} oninput={(e) => (view.query = e.currentTarget.value)} />
		</label>
		<Segmented
			items={[
				{ value: "all", label: "All" },
				{ value: "failing", label: "Failing" },
				{ value: "paused", label: "Paused" },
			]}
			value={view.filter}
			onchange={(v) => (view.filter = v as typeof view.filter)}
			label="Show"
		/>
	</div>

	{#if !store.loaded.has("flows")}
		<p class="m-0 text-body text-fg-muted">Loading flows…</p>
	{:else if store.errors.flows}
		<p class="m-0 text-body text-danger-text" role="alert">The flows could not be read: {store.errors.flows}</p>
	{:else if store.flows.length === 0}
		<EmptyState title="No flows yet" size="page">
			A flow is a series of HTTP requests with checks, run on this workspace's runner on a schedule or on demand. Start from a name, import a curl command, a Postman collection or an OpenAPI document, or ask the agent to write one from your API docs.
		</EmptyState>
	{:else if flows.length === 0}
		<p class="m-0 text-body text-fg-muted">No flow matches.</p>
	{:else}
		<table class="w-full border-collapse text-small max-md:hidden" data-flows-table>
			<thead>
				<tr class="text-left text-fg-muted">
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Name</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Status</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Schedule</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Environment</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium max-xl:hidden">Last runs</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Response time</th>
					<th scope="col" class="border-b border-line px-3 py-2 font-medium">Last run</th>
					<th scope="col" class="border-b border-line px-3 py-2"><span class="sr-only">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each flows as flow (flow.id)}
					{@const status = flowStatus(flow, store.live.has(flow.id))}
					<tr class="hover:bg-surface-hover" data-flow-row={flow.id} data-flow-name={flow.name}>
						<td class="border-b border-line px-3 py-2.5">
							<a href={href(flow)} class="block text-body font-medium text-fg no-underline hover:underline">{flow.name}</a>
							<span class="text-small text-fg-muted">{summary(flow)}</span>
						</td>
						<td class="border-b border-line px-3 py-2.5"><span data-flow-status={status.label}><Status label={status.label} tone={status.tone} /></span></td>
						<td class="whitespace-nowrap border-b border-line px-3 py-2.5 text-fg">{scheduleLabel(flow.schedule)}</td>
						<td class="border-b border-line px-3 py-2.5 font-mono text-fg">{envName(flow.environmentId)}</td>
						<td class="border-b border-line px-3 py-2.5 max-xl:hidden">{#if flow.recent.length}<HistoryBars bars={bars(flow)} label="Last runs of {flow.name}" slots={20} height={18} />{:else}<span class="text-fg-muted">None</span>{/if}</td>
						<td class="border-b border-line px-3 py-2.5">{#if times(flow).length > 1}<Sparkline points={times(flow)} label="Response time of {flow.name}" format={(v) => durationText(v)} width={110} height={24} />{:else}<span class="text-fg-muted">None</span>{/if}</td>
						<td class="whitespace-nowrap border-b border-line px-3 py-2.5 text-fg">
							{flow.lastRun ? relativeTime(flow.lastRun.startedAt) : "Never"}
							{#if flow.lastRun?.reason}<span class="block text-fg-muted">{flow.lastRun.reason === "runner_offline" ? "Runner offline" : flow.lastRun.reason.replaceAll("_", " ")}</span>{/if}
						</td>
						<td class="border-b border-line px-3 py-2.5 text-right">
							{#if canEdit}
								{#if paused(flow)}
									<Button variant="secondary" size="sm" onclick={() => onresume(flow)}>Resume</Button>
								{:else}
									<Button variant="secondary" size="sm" loading={store.live.has(flow.id)} disabled={store.live.has(flow.id) || flow.stepCount === 0} onclick={() => onrun(flow)}>Run</Button>
								{/if}
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<!-- A narrow window: one row per flow, its status and last run under the name. -->
		<ul class="m-0 flex list-none flex-col p-0 md:hidden" data-flows-list>
			{#each flows as flow (flow.id)}
				{@const status = flowStatus(flow, store.live.has(flow.id))}
				<li class="flex min-w-0 items-center gap-3 border-b border-line py-3" data-flow-row={flow.id} data-flow-name={flow.name}>
					<a href={href(flow)} class="flex min-w-0 flex-1 flex-col gap-1 no-underline">
						<span class="truncate text-body font-medium text-fg">{flow.name}</span>
						<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-fg-muted">
							<span data-flow-status={status.label}><Status label={status.label} tone={status.tone} /></span>
							{scheduleLabel(flow.schedule)}, {flow.lastRun ? relativeTime(flow.lastRun.startedAt) : "never run"}
						</span>
					</a>
					{#if canEdit && !paused(flow)}
						<Button variant="secondary" size="sm" loading={store.live.has(flow.id)} disabled={store.live.has(flow.id) || flow.stepCount === 0} onclick={() => onrun(flow)}>Run</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	<p class="m-0 text-small text-fg-muted">Ask the agent to write a flow from your API docs, or run <code class="font-mono">yard flow create</code> in a project.</p>
</div>
