<script lang="ts">
	import { timeAgo } from "@yard/shared";
	import { Alert, Badge, EmptyState, Icon } from "@yard/shared/ui";
	import type { ConflictRow } from "./landing.ts";

	/**
	 * Files › Conflicts (`~conflicts`, A §2.3): the project's open conflicts, files two writers changed in ways that
	 * could not be merged. A row opens the conflict in the three-way view (A23) at `~conflicts?id=<id>`, where the old
	 * `/conflicts?id=` lands too. Stateless: rows in, links out.
	 */
	let {
		rows,
		href,
		loading = false,
		error = null,
		now = Date.now(),
	}: {
		rows: ConflictRow[];
		/** The address that opens one. */
		href: (id: string) => string;
		loading?: boolean;
		error?: string | null;
		now?: number;
	} = $props();

	const ICON = { text: "file-text", image: "image", binary: "file" } as const;
</script>

<section class="files-conflicts" data-files-conflicts aria-label="Conflicts">
	{#if error}
		<Alert tone="danger" title="The conflicts could not be read">{error}</Alert>
	{:else if !rows.length}
		{#if loading}
			<div class="p-c3">Reading the conflicts…</div>
		{:else}
			<EmptyState title="No conflicts" icon="git-merge">When two people, agents or machines change a file in ways Yard can not merge, it waits here for someone to settle it.</EmptyState>
		{/if}
	{:else}
		<p class="p-c3 lead">{rows.length === 1 ? "1 file waits" : `${rows.length} files wait`} for someone to pick what stays. Opening one shows both versions side by side.</p>
		<div class="p-list lined" role="list">
			{#each rows as row (row.id)}
				<div class="p-row cf-row" role="listitem" data-conflict-row={row.id}>
					<Icon name={ICON[row.kind]} size={14} />
					<span class="cf-name"><a class="p-row-title" href={href(row.id)}>{row.name}</a><span class="p-row-meta p-mono">{row.folder || "Top folder"}</span></span>
					<span class="p-row-meta">{row.sides}</span>
					<span><Badge tone="warning">{row.source}</Badge></span>
					<span class="p-row-meta cf-when">{timeAgo(row.createdAt, { now })}</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.files-conflicts {
		padding: 12px 16px;
		overflow: auto;
		min-height: 0;
	}
	.cf-row {
		display: grid;
		grid-template-columns: 16px minmax(0, 2fr) minmax(0, 1.2fr) 168px 64px;
		gap: 12px;
		align-items: center;
	}
	.cf-name {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
	}
	.cf-name .p-row-title {
		flex: 0 1 auto;
	}
	.cf-name :global(.p-row-meta) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cf-when {
		text-align: right;
	}
	.lead {
		margin: 0 0 8px;
	}
	.p-row-title {
		color: inherit;
		text-decoration: none;
	}
	.p-row-title:hover {
		text-decoration: underline;
	}
</style>
