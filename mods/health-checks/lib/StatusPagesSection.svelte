<script lang="ts">
	import { EmptyState, Status } from "@yard/shared/ui";
	import { overallView } from "@yard/shared/status";
	import { pageStatus } from "@yard/web/lib/monitors/format.ts";
	import { plural } from "@yard/shared";
	import type { WorkspaceMonitors } from "@yard/web/lib/monitors/store.svelte.ts";

	interface Props {
		store: WorkspaceMonitors;
		base: string;
	}

	let { store, base }: Props = $props();
</script>

<div class="flex flex-col gap-4" data-monitors-status-pages>
	{#if !store.loaded.has("pages")}
		<p class="m-0 text-body text-fg-muted">Loading status pages…</p>
	{:else if store.errors.pages}
		<p class="m-0 text-body text-danger-text" role="alert">The status pages could not be read: {store.errors.pages}</p>
	{:else if store.pages.length === 0}
		<EmptyState title="No status pages yet" size="page">
			A status page shows the state of your flows and cron monitors to anyone, grouped into components, with incidents, maintenance and 90 days of history. It stays a draft until you publish it.
		</EmptyState>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each store.pages as p (p.id)}
				{@const published = pageStatus(p.published)}
				{@const overall = overallView(p.components)}
				<li class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3" data-status-page-row={p.id}>
					<div class="flex min-w-[220px] flex-1 flex-col gap-0.5">
						<a href="{base}/monitors/status/{p.id}" class="truncate text-body font-medium text-fg no-underline hover:underline">{p.title}</a>
						{#if p.published}
							<a href={p.publicUrl} target="_blank" rel="noopener noreferrer" class="truncate font-mono text-small text-accent-text no-underline hover:underline">/status/{p.slug}</a>
						{:else}
							<span class="truncate font-mono text-small text-fg-muted">/status/{p.slug}</span>
						{/if}
					</div>
					<Status label={published.label} tone={published.tone} />
					<span class="w-48 max-sm:w-auto"><Status label={p.components.length ? overall.label : "No components"} tone={p.components.length ? overall.tone : "neutral"} variant="plain" /></span>
					<span class="w-28 text-small text-fg max-sm:w-auto">{plural(p.components.length, "component")}</span>
					<span class="w-32 text-small max-sm:w-auto {p.openIncidents ? 'text-fg' : 'text-fg-muted'}">{p.openIncidents ? plural(p.openIncidents, "open incident") : "No open incident"}</span>
					<span class="w-28 text-small text-fg-muted max-sm:w-auto">{plural(p.subscribers, "subscriber")}</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
