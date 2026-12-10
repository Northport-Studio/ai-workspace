<script lang="ts">
	import type { Incident } from "@yard/shared/contract";
	import { EmptyState, Status, Tag } from "@yard/shared/ui";
	import { formatDuration, IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";
	import type { WorkspaceMonitors } from "@yard/web/lib/monitors/store.svelte.ts";

	interface Props {
		store: WorkspaceMonitors;
		base: string;
	}

	let { store, base }: Props = $props();

	const open = $derived(store.incidents.filter((i) => i.status !== "resolved"));
	const resolved = $derived(store.incidents.filter((i) => i.status === "resolved"));
</script>

{#snippet rows(list: Incident[])}
	<ul class="m-0 flex list-none flex-col p-0">
		{#each list as incident (incident.id)}
			{@const word = INCIDENT_STATUS[incident.status]}
			<li class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3" data-incident-row={incident.id}>
				<a href="{base}/monitors/incidents/{incident.id}" class="flex min-w-[220px] flex-1 flex-col gap-0.5 no-underline">
					<span class="truncate text-body font-medium text-fg">{incident.title}</span>
					<span class="truncate text-small text-fg-muted">On {incident.pageTitle}</span>
				</a>
				<span class="flex w-60 flex-wrap items-center gap-x-3 gap-y-1 max-sm:w-auto">
					<Status label={word.label} tone={word.tone} />
					<span class="text-small text-fg">{IMPACT[incident.impact].label}</span>
				</span>
				<span class="w-44 text-small text-fg max-sm:w-auto">
					{incident.resolvedAt ? `Resolved ${relativeTime(incident.resolvedAt)}, lasted ${formatDuration(incident.startedAt, incident.resolvedAt).toLowerCase()}` : `Started ${relativeTime(incident.startedAt)}`}
				</span>
				<span class="flex w-48 flex-wrap gap-1.5 max-sm:w-auto">
					{#if !incident.published}<Tag>Draft</Tag>{/if}
					{#if incident.autoCreated}<Tag>Opened by monitors</Tag>{/if}
					{#if incident.resolveProposedAt && incident.status !== "resolved"}<Status label="Monitors recovered" tone="warn" variant="plain" />{/if}
				</span>
			</li>
		{/each}
	</ul>
{/snippet}

<div class="flex flex-col gap-6" data-monitors-incidents>
	{#if !store.loaded.has("incidents")}
		<p class="m-0 text-body text-fg-muted">Loading incidents…</p>
	{:else if store.errors.incidents}
		<p class="m-0 text-body text-danger-text" role="alert">The incidents could not be read: {store.errors.incidents}</p>
	{:else if store.incidents.length === 0}
		<EmptyState title="No incidents" size="page">
			Incidents are reported on a status page, by you or, when a page opens them on its own, by its failing monitors. Each keeps its timeline of updates and a postmortem.
		</EmptyState>
	{:else}
		<section class="flex flex-col gap-1" data-incidents-open>
			<h2 class="m-0 text-h3 font-semibold">Open</h2>
			{#if open.length}{@render rows(open)}{:else}<p class="m-0 py-2 text-small text-fg-muted">None. Every incident is resolved.</p>{/if}
		</section>
		{#if resolved.length}
			<section class="flex flex-col gap-1" data-incidents-resolved>
				<h2 class="m-0 text-h3 font-semibold">Resolved</h2>
				{@render rows(resolved)}
			</section>
		{/if}
	{/if}
</div>
