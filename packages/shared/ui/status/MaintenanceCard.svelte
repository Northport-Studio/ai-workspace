<script lang="ts">
	import { affectedLabel, formatDateTime, TONE_ICON, type View } from "../../src/status/index.ts";
	import Status from "../Status.svelte";

	interface Props {
		maintenance: { title: string; body: string | null; componentIds: string[]; startsAt: string; endsAt: string; active: boolean };
		components: { id: string; name: string }[];
		/** For "completed" against "scheduled"; defaults to the time of rendering. */
		now?: Date;
	}

	let { maintenance, components, now = new Date() }: Props = $props();

	const view: View = $derived(maintenance.active ? { label: "In progress", tone: "info" } : new Date(maintenance.endsAt) <= now ? { label: "Completed", tone: "ok" } : { label: "Scheduled", tone: "neutral" });
</script>

<article class="flex flex-col gap-1 px-5 py-4">
	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
		<h3 class="m-0 min-w-0 flex-1 break-words text-(length:--text-md)/(--lh) font-semibold">{maintenance.title}</h3>
		<Status label={view.label} tone={view.tone} icon={TONE_ICON[view.tone]} />
	</div>
	<div class="flex flex-wrap gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span>Affects {affectedLabel(maintenance.componentIds, components)}</span>
		<span><time datetime={maintenance.startsAt}>{formatDateTime(maintenance.startsAt)}</time> to <time datetime={maintenance.endsAt}>{formatDateTime(maintenance.endsAt)}</time></span>
	</div>
	{#if maintenance.body}<p class="m-0 mt-2 whitespace-pre-line break-words">{maintenance.body}</p>{/if}
</article>
