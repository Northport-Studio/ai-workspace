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
	<div class="flex flex-col gap-8">
		<header class="flex flex-col gap-2">
			<h1 class="m-0 break-words text-h2 font-semibold sm:text-h1">{data.page.title}</h1>
			<p class="m-0 text-fg-muted">Incident history</p>
			<StatusNav {slug} current="history" subscriptions={data.page.subscriptionsEnabled} />
		</header>
		<section class="flex flex-col gap-3" aria-labelledby="incidents">
			<h2 id="incidents" class="m-0 text-h3 font-semibold">Incidents</h2>
			{#if data.incidents.length}
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each data.incidents as incident (incident.id)}<IncidentCard {incident} components={data.components} href={`/status/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incident.id)}`} />{/each}
				</div>
			{:else}
				<p class="m-0 text-fg-muted">No incidents have been posted.</p>
			{/if}
		</section>
		<section class="flex flex-col gap-3" aria-labelledby="past-maintenance">
			<h2 id="past-maintenance" class="m-0 text-h3 font-semibold">Past maintenance</h2>
			{#if data.maintenance.length}
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each data.maintenance as maintenance (maintenance.id)}<MaintenanceCard {maintenance} components={data.components} />{/each}
				</div>
			{:else}
				<p class="m-0 text-fg-muted">None.</p>
			{/if}
		</section>
	</div>
{:else if view.error}
	<Message heading={view.error.status === 404 ? "No status page here" : "History unavailable"} text={view.error.message} />
{:else}
	<div class="flex justify-center py-10"><Spinner size={18} /></div>
{/if}
