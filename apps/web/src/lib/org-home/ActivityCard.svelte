<script lang="ts">
	/* Recent activity over the org's projects (plan O3): the items that changed, newest first. Stateless. */
	import { timeAgo } from "@yard/shared";
	import type { OrgHome } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";

	interface Props {
		org: string;
		activity: OrgHome["activity"];
		guest: boolean;
		keyHue: (key: string | null) => string;
	}

	let { org, activity, guest, keyHue }: Props = $props();
</script>

<section class="p-card" aria-label="Recent activity">
	<div class="p-card-head"><Icon name="history" class="p-i" />Recent activity<span class="p-c3">{guest ? "your projects" : "all projects"}</span></div>
	{#if activity.length}
		<div class="p-activity-list">
			{#each activity as a (a.ref + a.at)}
				<div class="p-activity">
					<Icon name="circle-dot" class="p-i" />
					<span class="p-ell"><a class="p-chip" data-type="issue" href={`/${org}/${a.projectKey}/items/${a.ref}`}><span class="p-chip-id">{a.ref}</span></a> {a.title}</span>
					<span class="p-proj"><span class={["p-pdot", keyHue(a.projectKey)]} aria-hidden="true"></span>{a.projectKey}</span>
					<span class="p-activity-time">{timeAgo(a.at)}</span>
				</div>
			{/each}
		</div>
	{:else}
		<p class="p-c3 p-sm empty">Nothing has changed lately.</p>
	{/if}
</section>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
</style>
