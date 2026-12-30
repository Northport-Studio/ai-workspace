<script lang="ts">
	/* The org's agents on its home (plan O3): each connected model with its provider. Stateless. */
	import type { OrgHome } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";

	interface Props {
		org: string;
		agents: OrgHome["agents"];
	}

	let { org, agents }: Props = $props();
</script>

<section class="p-card" aria-label="Agents">
	<div class="p-card-head"><Icon name="bot" class="p-i" />Agents<span class="p-c3">the models the org connected</span></div>
	{#if agents.length}
		<div class="p-list">
			{#each agents as a (a.id)}
				<div class="p-row tall">
					<span class={["p-avatar agent sm", `ag-${a.provider}`]} aria-hidden="true">{a.name.slice(0, 2)}</span>
					<div class="p-row-main"><span class="p-row-title">{a.name}</span><span class="p-row-sub">{a.provider} · {a.model}</span></div>
				</div>
			{/each}
		</div>
	{:else}
		<p class="p-c3 p-sm empty">No agents yet. <a href={`/${org}/settings/models`}>Connect a model</a></p>
	{/if}
</section>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
</style>
