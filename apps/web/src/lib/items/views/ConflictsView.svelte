<script lang="ts">
	/*
	 * Items › Conflicts (W15): the open conflicts across the scope's items, newest first (`conflicts.ts`). A row names
	 * its file and its item; it opens the item's Changes tab, where the conflict is settled hunk by hunk, and "Files"
	 * opens it in Files' three-way view. On a phone each row stacks in three lines. Stateless: rows in, links out.
	 */
	import { timeAgo } from "@yard/shared";
	import { Alert, Badge, EmptyState, Icon } from "@yard/shared/ui";
	import { conflictsLead, type ItemConflictRow } from "./conflicts.ts";

	let {
		rows,
		titled = false,
		phone = false,
		loading = false,
		error = null,
		now = Date.now(),
	}: {
		rows: ItemConflictRow[];
		/** Several projects: each row names its project too. */
		titled?: boolean;
		phone?: boolean;
		loading?: boolean;
		error?: string | null;
		now?: number;
	} = $props();

	const ICON = { text: "file-text", image: "image", binary: "file" } as const;
</script>

<section class="item-conflicts" class:phone data-items-conflicts aria-label="Conflicts">
	{#if error}
		<Alert tone="danger" title="The conflicts could not be read">{error}</Alert>
	{:else if !rows.length}
		{#if loading}
			<div class="p-c3">Reading the conflicts…</div>
		{:else}
			<EmptyState title="No conflicts" icon="git-merge">When two people, agents or machines change an item's file in ways Yard can not merge, it waits here for someone to settle it.</EmptyState>
		{/if}
	{:else}
		<p class="p-c3 lead">{conflictsLead(rows)} Opening one shows both versions side by side.</p>
		<div class="p-list lined" role="list">
			{#each rows as row (row.id)}
				<div class="p-row cf-row" role="listitem" data-conflict-row={row.id}>
					<Icon name={ICON[row.kind]} size={14} />
					<span class="cf-main">
						<a class="p-row-title" href={row.href} data-conflict-open>{row.name}</a>
						<span class="p-row-meta p-mono cf-folder">{row.folder || "Top folder"}</span>
					</span>
					<span class="cf-item p-row-meta" data-conflict-item>
						<Icon name={row.item ? "list-checks" : "folder"} size={12} />
						<span class="cf-item-name">{row.item ? row.item.title : "Project files"}{titled ? ` · ${row.projectName}` : ""}</span>
					</span>
					<span class="p-row-meta cf-sides">{row.sides}</span>
					<span class="cf-source"><Badge tone="warning">{row.source}</Badge></span>
					<span class="p-row-meta cf-when">{timeAgo(row.createdAt, { now })}</span>
					{#if row.item}
						<a class="p-row-meta cf-files" href={row.filesHref} data-conflict-files>Files</a>
					{:else}
						<span></span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.item-conflicts {
		padding: var(--s3) var(--s4);
		overflow: auto;
		min-height: 0;
	}
	.cf-row {
		display: grid;
		grid-template-columns: 16px minmax(0, 1.6fr) minmax(0, 1.6fr) minmax(0, 1.2fr) max-content 64px 40px;
		gap: var(--s3);
		align-items: center;
	}
	.cf-main,
	.cf-item {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
	}
	.cf-item {
		align-items: center;
		gap: var(--s1);
	}
	.cf-main .p-row-title {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cf-folder {
		flex: 1 1 0;
	}
	.cf-folder,
	.cf-item-name,
	.cf-sides {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.cf-when,
	.cf-files {
		text-align: right;
	}
	.lead {
		margin: 0 0 var(--s2);
	}
	.p-row-title,
	.cf-files {
		color: inherit;
		text-decoration: none;
	}
	.p-row-title:hover,
	.cf-files:hover {
		text-decoration: underline;
	}
	/* Phone: the file and its item on the first line, who and when on the second; the whole row is the link's size. */
	.phone {
		padding: var(--s2) var(--s3);
	}
	.phone .cf-row {
		grid-template-columns: 16px minmax(0, 1fr) auto;
		grid-template-areas: "icon main when" "icon item item" "icon sides source";
		row-gap: var(--s1);
		height: auto;
		min-height: 44px;
		padding-block: var(--s2);
	}
	.phone .cf-row > :global(:first-child) {
		grid-area: icon;
		align-self: start;
		margin-top: 3px;
	}
	.phone .cf-main {
		grid-area: main;
	}
	.phone .cf-item {
		grid-area: item;
	}
	.phone .cf-sides {
		grid-area: sides;
	}
	.phone .cf-source {
		grid-area: source;
		justify-self: end;
	}
	.phone .cf-when {
		grid-area: when;
	}
	.phone .cf-files,
	.phone .cf-row > span:last-child:empty {
		display: none;
	}
	.phone .cf-folder {
		display: none;
	}
</style>
