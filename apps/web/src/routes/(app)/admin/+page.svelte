<script lang="ts">
	import { onMount } from "svelte";
	import { Icon, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";

	onMount(() => void admin.loadOverview());
	const o = $derived(admin.overview);
	const rows = $derived(
		o
			? [
					{ href: "/admin/users", label: "People", value: String(o.users) },
					{ href: "/admin/orgs", label: "Organizations", value: String(o.orgs), detail: `${o.workspaces} workspaces` },
					{ href: "/admin/runners", label: "Runners online", value: `${o.runners.online} of ${o.runners.total}`, detail: o.runners.pendingDevices ? `${o.runners.pendingDevices} waiting for a machine decision` : undefined },
					{ href: "/admin/usage", label: "Agent turns", value: String(o.turnsLastDay), detail: "Last 24 hours" },
					{ href: "/admin/feedback", label: "New feedback", value: String(o.openFeedback) },
					{ href: "/admin/email", label: "Failed emails", value: String(o.failedEmailsLastDay), detail: "Last 24 hours" },
				]
			: [],
	);
</script>

<SettingsHeading first title="Overview" description="Across every organization on this instance." />
{#if !o}
	<Skeleton width={240} />
{:else}
	<ul class="m-0 flex max-w-[640px] list-none flex-col overflow-hidden rounded-panel border border-line bg-surface p-0" data-admin-overview>
		{#each rows as row, i (row.href)}
			<li class:border-t={i > 0} class="border-line">
				<a href={row.href} class="flex min-h-11 items-center gap-3 px-4 py-2 text-fg no-underline transition-colors duration-150 hover:bg-surface-hover">
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="text-body">{row.label}</span>
						{#if row.detail}<span class="text-small text-fg-muted">{row.detail}</span>{/if}
					</span>
					<span class="text-body font-medium tabular-nums">{row.value}</span>
					<Icon name="chevron-right" size={16} class="text-fg-muted" />
				</a>
			</li>
		{/each}
	</ul>
{/if}
