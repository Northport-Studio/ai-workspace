<script lang="ts">
	/* Organization settings, Usage: what every workspace's containers use right now (admins). */
	import { untrack } from "svelte";
	import { Banner, Button, ContainerUsageTable, EmptyState, SettingsHeading, StatTile } from "@yard/shared/ui";
	import { type OrgUsageState, usageRows, usageTotals } from "#lib/settings/org-usage.svelte.ts";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		orgState: OrgState;
		/** What the workspaces use, made by the org layout while this section is open. */
		usage: OrgUsageState;
	}

	let { orgState, usage }: Props = $props();

	const org = $derived(orgState.org);

	$effect(() => {
		if (!orgState.org?.id || !orgState.isAdmin) return;
		return untrack(() => usage.watch());
	});

	const reading = $derived(usage.usage);
	const totals = $derived(reading ? usageTotals(reading) : []);
	const rows = $derived(reading && org ? reading.workspaces.flatMap((w) => usageRows(w, `/${org.slug}/w/${w.slug}?settings=resources`)) : []);
	const unsupported = $derived(!!reading && reading.workspaces.some((w) => w.usage && !w.usage.supported));
</script>

{#if org}
	<div class="contents" data-page="settings-usage">
		<SettingsHeading first title="Usage" description="What {org.name}'s workspaces use right now, from the computers that are online. Each workspace's Resources settings show more and set its limits.">
			{#snippet aside()}
				{#if reading}<span class="text-(length:--text-sm)/(--lh)" data-usage-measured>{usage.stale ? `Last measured ${relativeTime(reading.measuredAt)}` : "Live"}</span>{/if}
			{/snippet}
		</SettingsHeading>

		{#if !orgState.isAdmin}
			<Banner tone="info">Only admins can see what the organization's workspaces use.</Banner>
		{:else}
			{#if usage.error && (!reading || usage.forbidden)}
				<Banner tone="red">
					{usage.error}
					{#snippet action()}{#if !usage.forbidden}<Button variant="secondary" size="sm" onclick={() => usage.load()}>Try again</Button>{/if}{/snippet}
				</Banner>
			{:else if usage.stale}
				<Banner tone="amber">The last reading failed ({usage.error}); these numbers are from {relativeTime(reading?.measuredAt)}.</Banner>
			{/if}

			{#if reading}
				<div class="grid grid-cols-2 gap-[8px] sm:grid-cols-3" data-usage-totals>
					{#each totals as total (total.label)}
						<StatTile label={total.label} value={total.value} detail={total.detail} stale={usage.stale} />
					{/each}
				</div>

				<SettingsHeading title="Containers" description="Every container in the organization: each workspace's own, and one per open project. Select a workspace to open its Resources settings." />
				{#if rows.length === 0}
					<EmptyState size="page" title="No workspaces yet">Containers show up here once a workspace is created.</EmptyState>
				{:else}
					<ContainerUsageTable {rows} label="Containers in {org.name}" stale={usage.stale} />
				{/if}
				{#if unsupported}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-usage-unsupported>
						Some computers work in direct mode: their workspaces run on the machine itself, without containers around them, so only their disk is measured.
					</p>
				{/if}
			{:else if usage.loading || !usage.error}
				<div class="grid grid-cols-2 gap-[8px] sm:grid-cols-3" aria-busy="true" aria-label="Loading">
					{#each { length: 5 }, i (i)}<div class="h-[78px] rounded-(--r-3) border border-line bg-(--panel)" aria-hidden="true"></div>{/each}
				</div>
			{/if}
		{/if}
	</div>
{/if}
