<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { IncidentCard, Spinner } from "@yard/shared/ui";
	import Message from "../../../../Message.svelte";
	import StatusNav from "../../../../StatusNav.svelte";
	import { statusIncident } from "../../../../status.svelte.ts";

	const view = statusIncident();
	const slug = $derived(page.params.slug ?? "");
	const id = $derived(page.params.id ?? "");

	$effect(() => {
		const [s, i] = [slug, id];
		untrack(() => view.load(s, i));
	});

	const data = $derived(view.data);
	const pm = $derived(data?.incident.postmortem ?? null);
	const sections = $derived(
		pm
			? ([
					["Summary", pm.summary],
					["Impact", pm.impact],
					["Root cause", pm.rootCause],
					["Contributing factors", pm.contributingFactors],
					["Resolution", pm.resolution],
					["Lessons learned", pm.lessons],
				].filter(([, text]) => text) as [string, string][])
			: [],
	);
</script>

<svelte:head><title>{data ? `${data.incident.title}: ${data.page.title} status` : "Incident"}</title></svelte:head>

{#if data}
	<div class="flex flex-col gap-8">
		<header class="flex flex-col gap-2">
			<a class="text-small text-accent-text underline-offset-2 hover:underline" href={`/status/${encodeURIComponent(slug)}`}>{data.page.title}</a>
			<h1 class="m-0 break-words text-h2 font-semibold sm:text-h1">{data.incident.title}</h1>
			<StatusNav {slug} current={null} subscriptions={data.page.subscriptionsEnabled} />
		</header>
		<div class="rounded-panel border border-line bg-surface"><IncidentCard incident={data.incident} components={data.components} allUpdates /></div>
		{#if pm}
			<section class="flex flex-col gap-3" aria-labelledby="postmortem">
				<h2 id="postmortem" class="m-0 text-h3 font-semibold">Postmortem</h2>
				<div class="flex flex-col gap-4 rounded-panel border border-line bg-surface px-5 py-4">
					{#each sections as [heading, text] (heading)}
						<div class="flex flex-col gap-1">
							<h3 class="m-0 text-body font-semibold">{heading}</h3>
							<p class="m-0 whitespace-pre-line break-words">{text}</p>
						</div>
					{/each}
					{#if pm.actionItems.length}
						<div class="flex flex-col gap-1">
							<h3 class="m-0 text-body font-semibold">Action items</h3>
							<ul class="m-0 pl-5">
								{#each pm.actionItems as item, i (i)}<li>{item.title} <span class="text-fg-muted">({item.done ? "done" : "open"})</span></li>{/each}
							</ul>
						</div>
					{/if}
				</div>
			</section>
		{/if}
	</div>
{:else if view.error}
	<Message heading="No such incident" text={view.error.message} />
{:else}
	<div class="flex justify-center py-10"><Spinner size={18} /></div>
{/if}
