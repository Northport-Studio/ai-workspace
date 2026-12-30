<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { IncidentCard, MaintenanceCard, Spinner } from "@yard/shared/ui";
	import Message from "../../../Message.svelte";
	import StatusNav from "../../../StatusNav.svelte";
	import { statusHistory } from "../../../status.svelte.ts";

	const view = statusHistory();
	const slug = $derived(page.params.slug ?? "");

	$effect(() => {
		const current = slug;
		untrack(() => view.load(current));
	});

	const data = $derived(view.data);
</script>

<svelte:head><title>{data ? `${data.page.title} incident history` : "Incident history"}</title></svelte:head>

{#if data}
	<div class="p-vstack gap-8">
		<header class="p-vstack gap-2">
			<h1 class="status-h1 break-words">{data.page.title}</h1>
			<p class="status-lead">Incident history</p>
			<StatusNav {slug} current="history" subscriptions={data.page.subscriptionsEnabled} />
		</header>
		<section class="p-vstack gap-3" aria-labelledby="incidents">
			<h2 id="incidents" class="status-h2">Incidents</h2>
			{#if data.incidents.length}
				<div class="status-panel divide-y divide-(--line)">
					{#each data.incidents as incident (incident.id)}<IncidentCard {incident} components={data.components} href={`/status/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incident.id)}`} />{/each}
				</div>
			{:else}
				<p class="status-lead">No incidents have been posted.</p>
			{/if}
		</section>
		<section class="p-vstack gap-3" aria-labelledby="past-maintenance">
			<h2 id="past-maintenance" class="status-h2">Past maintenance</h2>
			{#if data.maintenance.length}
				<div class="status-panel divide-y divide-(--line)">
					{#each data.maintenance as maintenance (maintenance.id)}<MaintenanceCard {maintenance} components={data.components} />{/each}
				</div>
			{:else}
				<p class="status-lead">None.</p>
			{/if}
		</section>
	</div>
{:else if view.error}
	<Message heading={view.error.status === 404 ? "No status page here" : "History unavailable"} text={view.error.message} />
{:else}
	<div class="p-hstack justify-center py-10"><Spinner size={18} /></div>
{/if}
