<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Button, IncidentCard, MaintenanceCard, Spinner, Status, StatusComponentRow, TextField } from "@yard/shared/ui";
	import { OVERALL, formatDateTime, overallView, TONE_ICON } from "@yard/shared/status";
	import Message from "../../Message.svelte";
	import StatusNav from "../../StatusNav.svelte";
	import { statusPage, SubscribeForm } from "../../status.svelte.ts";

	const view = statusPage();
	const form = new SubscribeForm();
	const slug = $derived(page.params.slug ?? "");

	$effect(() => {
		const current = slug;
		untrack(() => view.load(current));
		// Fresh every minute, as long as the page is open.
		const timer = setInterval(() => void view.load(current), 60_000);
		return () => clearInterval(timer);
	});

	const data = $derived(view.data);
	const active = $derived(data?.maintenance.filter((m) => m.active) ?? []);
	const upcoming = $derived(data?.maintenance.filter((m) => !m.active) ?? []);
	const incidentHref = (id: string) => `/status/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(id)}`;
	const overallOf = (d: { components?: Parameters<typeof overallView>[0]; state: keyof typeof OVERALL }) => (d.components ? overallView(d.components) : OVERALL[d.state]);
</script>

<svelte:head><title>{data ? `${data.page.title} status` : "Status"}</title></svelte:head>

{#if data}
	<div class="flex flex-col gap-8" data-status-page={data.page.slug}>
		<header class="flex flex-col gap-2">
			<h1 class="m-0 break-words text-h2 font-semibold sm:text-h1">{data.page.title}</h1>
			{#if data.page.description}<p class="m-0 text-fg-muted">{data.page.description}</p>{/if}
			<StatusNav {slug} current="status" subscriptions={data.page.subscriptionsEnabled} />
		</header>

		<Status variant="banner" label={overallOf(data).label} tone={overallOf(data).tone} icon={TONE_ICON[overallOf(data).tone]}>Updated <time datetime={data.updatedAt}>{formatDateTime(data.updatedAt)}</time></Status>

		{#if data.incidents.length}
			<section class="flex flex-col gap-3" aria-labelledby="open-incidents">
				<h2 id="open-incidents" class="m-0 text-h3 font-semibold">Open incidents</h2>
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each data.incidents as incident (incident.id)}<IncidentCard {incident} components={data.components} href={incidentHref(incident.id)} allUpdates />{/each}
				</div>
			</section>
		{/if}

		{#if active.length}
			<section class="flex flex-col gap-3" aria-labelledby="maintenance-now">
				<h2 id="maintenance-now" class="m-0 text-h3 font-semibold">Maintenance in progress</h2>
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each active as maintenance (maintenance.id)}<MaintenanceCard {maintenance} components={data.components} />{/each}
				</div>
			</section>
		{/if}

		<section class="flex flex-col gap-3" aria-labelledby="components">
			<h2 id="components" class="m-0 text-h3 font-semibold">Components</h2>
			{#if data.components.length}
				<ul class="m-0 list-none divide-y divide-line rounded-panel border border-line bg-surface p-0">
					{#each data.components as component (component.id)}
						<li class="px-5 py-4"><StatusComponentRow {...component} /></li>
					{/each}
				</ul>
				<div class="flex flex-wrap gap-x-4 gap-y-1 text-small text-fg-muted" aria-hidden="true">
					<span class="inline-flex items-center gap-1.5"><i class="inline-block size-2.5 bg-ok"></i>No problems</span>
					<span class="inline-flex items-center gap-1.5"><i class="inline-block size-2.5 bg-warn"></i>Some checks failed</span>
					<span class="inline-flex items-center gap-1.5"><i class="inline-block size-2.5 bg-danger"></i>Down</span>
					<span class="inline-flex items-center gap-1.5"><i class="inline-block size-2.5 bg-gray-5"></i>No data</span>
				</div>
			{:else}
				<p class="m-0 text-fg-muted">No components yet.</p>
			{/if}
		</section>

		{#if upcoming.length}
			<section class="flex flex-col gap-3" aria-labelledby="maintenance-next">
				<h2 id="maintenance-next" class="m-0 text-h3 font-semibold">Scheduled maintenance</h2>
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each upcoming as maintenance (maintenance.id)}<MaintenanceCard {maintenance} components={data.components} />{/each}
				</div>
			</section>
		{/if}

		<section class="flex flex-col gap-3" aria-labelledby="recent">
			<h2 id="recent" class="m-0 text-h3 font-semibold">Past 7 days</h2>
			{#if data.recent.length}
				<div class="divide-y divide-line rounded-panel border border-line bg-surface">
					{#each data.recent as incident (incident.id)}<IncidentCard {incident} components={data.components} href={incidentHref(incident.id)} />{/each}
				</div>
			{:else}
				<p class="m-0 text-fg-muted">No incidents in the past 7 days.</p>
			{/if}
			<a class="text-small text-accent-text underline-offset-2 hover:underline" href={`/status/${encodeURIComponent(slug)}/history`}>All incidents</a>
		</section>

		{#if data.page.subscriptionsEnabled}
			<section id="subscribe" class="flex flex-col gap-3" aria-labelledby="subscribe-heading">
				<h2 id="subscribe-heading" class="m-0 text-h3 font-semibold">Get updates by email</h2>
				<p class="m-0 text-fg-muted">We email you when an incident is posted or updated and when maintenance starts and ends. You confirm your address first, and every email has an unsubscribe link.</p>
				<form
					class="flex flex-wrap items-start gap-2"
					onsubmit={(event) => {
						event.preventDefault();
						void form.submit(slug);
					}}
				>
					<TextField class="min-w-0 flex-[1_1_220px]" size="lg" type="email" label="Email address" placeholder="you@example.com" autocomplete="email" value={form.email} oninput={(v) => (form.email = v)} error={form.error} />
					<Button class="mt-auto" variant="primary" size="lg" type="submit" loading={form.busy}>Subscribe</Button>
				</form>
				{#if form.done}<p class="m-0 rounded-panel bg-ok-bg px-4 py-3 text-ok-text" role="status">{form.done}</p>{/if}
			</section>
		{/if}
	</div>
{:else if view.error}
	<Message heading={view.error.status === 404 ? "No status page here" : "Status unavailable"} text={view.error.message} />
{:else}
	<div class="flex justify-center py-10" aria-label={OVERALL.unknown.label}><Spinner size={18} /></div>
{/if}
