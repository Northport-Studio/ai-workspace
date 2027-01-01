<script lang="ts">
	/*
	 * The org's next automation runs (plan O3): each with how it starts, when, where it runs, its project and a badge
	 * when its last runs went wrong; "All N" opens the list. Stateless.
	 */
	import type { OrgHome } from "@yard/shared/contract";
	import { Badge, Icon } from "@yard/shared/ui";
	import { healthBadge, TRIGGER } from "./org-home.ts";

	interface Props {
		org: string;
		runs: OrgHome["nextRuns"];
		/** Every enabled automation over the caller's projects, for "All N"; the link has no count without it. */
		total?: number;
		/** A project key's dot class (`p-hueN` or `all`). */
		keyHue: (key: string | null) => string;
	}

	let { org, runs, total, keyHue }: Props = $props();
	const when = (at: string) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });
</script>

<section class="p-card" aria-label="Automations">
	<div class="p-card-head">
		<Icon name="workflow" class="p-i" />Automations<span class="p-c3">next runs</span>
		<span class="p-card-actions"><a class="p-btn ghost sm" href={`/${org}/all/automations`}>{total ? `All ${total}` : "All"}</a></span>
	</div>
	{#if runs.length}
		<div class="p-list">
			{#each runs as r (r.automationId)}
				{@const t = r.trigger ? TRIGGER[r.trigger] : TRIGGER.schedule}
				{@const bad = healthBadge(r.health)}
				<a class="p-row tall" href={`/${org}/${r.projectKey ?? "all"}/automations/${r.slug}`}>
					<span class="p-kind sm k-auto" title={t.label}><Icon name={t.icon} class="p-i" /></span>
					<div class="p-row-main">
						<span class="p-row-title">{r.title}</span>
						<span class="p-row-sub">{[r.trigger && r.trigger !== "schedule" ? t.label : null, when(r.at), r.machine].filter(Boolean).join(" · ")}</span>
					</div>
					<span class="p-proj"><span class={["p-pdot", keyHue(r.projectKey)]} aria-hidden="true"></span>{r.projectKey ?? "Org"}</span>
					{#if bad}
						<Badge tone={bad.tone}>{bad.label}</Badge>
					{:else if r.health === "up"}
						<Icon name="circle-check" class="p-i sm p-t-success" label="Healthy" />
					{/if}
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
