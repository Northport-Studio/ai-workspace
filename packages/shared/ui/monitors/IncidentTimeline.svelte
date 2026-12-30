<script lang="ts">
	import type { IncidentStatus } from "../../src/contract/status.ts";
	import { INCIDENT_STATUS } from "../../src/status/index.ts";
	import Status from "../Status.svelte";

	interface Props {
		/** The incident's updates, newest first. */
		updates: { id: string; status: IncidentStatus; body: string; createdAt: string }[];
		/** What the list says without updates. */
		empty?: string;
	}

	let { updates, empty = "No updates yet." }: Props = $props();

	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
	const paragraphs = (text: string) => text.split(/\n{2,}/);
</script>

{#if updates.length}
	<ol class="m-0 flex list-none flex-col p-0" data-incident-timeline>
		{#each updates as update (update.id)}
			{@const word = INCIDENT_STATUS[update.status]}
			<li class="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1.5 border-b border-line py-3 last:border-b-0 sm:grid-cols-[168px_minmax(0,1fr)]" data-incident-update={update.id}>
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-col sm:items-start">
					<Status label={word.label} tone={word.tone} />
					<time class="text-(length:--text-sm)/(--lh) text-(--text-2)" datetime={update.createdAt}>{when(update.createdAt)}</time>
				</div>
				<div class="flex min-w-0 flex-col gap-2 break-words text-(length:--text-md)/(--lh) text-fg">
					{#each paragraphs(update.body) as p, i (i)}<p class="m-0 whitespace-pre-line">{p}</p>{/each}
				</div>
			</li>
		{/each}
	</ol>
{:else}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{empty}</p>
{/if}
