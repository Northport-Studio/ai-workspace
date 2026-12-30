<script lang="ts" module>
	export interface IncidentCardData {
		id: string;
		title: string;
		status: "investigating" | "identified" | "monitoring" | "resolved";
		impact: "none" | "minor" | "major" | "critical";
		componentIds: string[];
		startedAt: string;
		resolvedAt: string | null;
		/** Newest first. */
		updates: { id: string; status: "investigating" | "identified" | "monitoring" | "resolved"; body: string; createdAt: string }[];
	}
</script>

<script lang="ts">
	import { affectedLabel, formatDateTime, formatDuration, IMPACT, INCIDENT_STATUS, TONE_ICON } from "../../src/status/index.ts";
	import Status from "../Status.svelte";

	interface Props {
		incident: IncidentCardData;
		/** The page's components, to name the affected ones. */
		components: { id: string; name: string }[];
		/** Makes the title a link to the incident's page. */
		href?: string;
		/** Every update (the incident's own page), or only the latest. */
		allUpdates?: boolean;
	}

	let { incident, components, href, allUpdates = false }: Props = $props();

	const view = $derived(INCIDENT_STATUS[incident.status]);
	const updates = $derived(allUpdates ? incident.updates : incident.updates.slice(0, 1));
	const paragraphs = (text: string) => text.split(/\n{2,}/);
</script>

<article class="flex flex-col gap-1 px-5 py-4">
	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
		<h3 class="m-0 min-w-0 flex-1 break-words text-(length:--text-md)/(--lh) font-semibold">
			{#if href}<a class="text-accent-text underline-offset-2 hover:underline" {href}>{incident.title}</a>{:else}{incident.title}{/if}
		</h3>
		<Status label={view.label} tone={view.tone} icon={TONE_ICON[view.tone]} />
	</div>
	<div class="flex flex-wrap gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span>{IMPACT[incident.impact].label}</span>
		<span>Affects {affectedLabel(incident.componentIds, components)}</span>
		<span>Started <time datetime={incident.startedAt}>{formatDateTime(incident.startedAt)}</time></span>
		{#if incident.resolvedAt}<span>Lasted {formatDuration(incident.startedAt, incident.resolvedAt)}</span>{/if}
	</div>
	<ol class="m-0 mt-2 list-none divide-y divide-line p-0">
		{#each updates as update (update.id)}
			<li class="grid grid-cols-1 gap-x-4 gap-y-1 py-3 sm:grid-cols-[176px_minmax(0,1fr)]">
				<div class="flex gap-2 text-(length:--text-sm)/(--lh) text-(--text-2) sm:flex-col sm:gap-0"><span>{INCIDENT_STATUS[update.status].label}</span><time datetime={update.createdAt}>{formatDateTime(update.createdAt)}</time></div>
				<div class="flex flex-col gap-2 break-words">
					{#each paragraphs(update.body) as p, i (i)}<p class="m-0 whitespace-pre-line">{p}</p>{/each}
				</div>
			</li>
		{/each}
	</ol>
</article>
