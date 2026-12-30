<script lang="ts">
	/* The org's next automation runs (plan O3), each with its project. Stateless. */
	import type { OrgHome } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";

	interface Props {
		org: string;
		runs: OrgHome["nextRuns"];
		/** A project key's dot class (`p-hueN` or `all`). */
		keyHue: (key: string | null) => string;
	}

	let { org, runs, keyHue }: Props = $props();
	const when = (at: string) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });
</script>

<section class="p-card" aria-label="Automations">
	<div class="p-card-head"><Icon name="workflow" class="p-i" />Automations<span class="p-c3">next runs</span></div>
	{#if runs.length}
		<div class="p-list">
			{#each runs as r (r.automationId)}
				<a class="p-row tall" href={`/${org}/${r.projectKey ?? "all"}/automations/${r.slug}`}>
					<span class="p-kind sm k-auto"><Icon name="clock" class="p-i" /></span>
					<div class="p-row-main"><span class="p-row-title">{r.title}</span><span class="p-row-sub">{when(r.at)}</span></div>
					<span class="p-proj"><span class={["p-pdot", keyHue(r.projectKey)]} aria-hidden="true"></span>{r.projectKey ?? "Org"}</span>
				</a>
			{/each}
		</div>
	{:else}
		<p class="p-c3 p-sm empty">Nothing is scheduled.</p>
	{/if}
</section>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
	a.p-row {
		color: inherit;
		text-decoration: none;
	}
</style>
