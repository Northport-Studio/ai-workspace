<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import { COLLECTION_WORDS, type CollectionRow, type FilesCollectionKind } from "./collections.ts";

	/**
	 * One of Files' gathered lists (A14): Recent, Starred or Tray, each row a file with the folder it sits in. A row
	 * opens its folder. Stateless: rows in, `onremove` out (Tray only).
	 */
	let {
		kind,
		rows,
		loading = false,
		onremove,
	}: {
		kind: FilesCollectionKind;
		rows: CollectionRow[];
		loading?: boolean;
		onremove?: (row: CollectionRow) => void;
	} = $props();

	const words = $derived(COLLECTION_WORDS[kind]);
	const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
</script>

<section class="files-collection" data-files-collection={kind} aria-label={words.title}>
	{#if !rows.length}
		<div class="p-empty">
			<div class="p-empty-title">{loading ? "Loading…" : `Nothing in ${words.title}`}</div>
			{#if !loading}<div class="p-empty-text">{words.empty}</div>{/if}
		</div>
	{:else}
		<div class="p-list lined" role="list">
			{#each rows as row (row.id)}
				<div class="p-row" role="listitem">
					<Icon name={row.icon} size={14} />
					<a class="p-row-title" href={row.href}>{row.name}</a>
					<span class="p-row-meta">{row.folder || "Top folder"}</span>
					{#if row.at}<span class="p-row-meta">{when(row.at)}</span>{/if}
					{#if onremove}
						<span class="p-row-actions">
							<button type="button" class="p-btn ghost icon sm" aria-label={`Take ${row.name} out of the tray`} onclick={() => onremove(row)}><Icon name="x" size={12} /></button>
						</span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.files-collection {
		padding: 12px 16px;
		overflow: auto;
		min-height: 0;
	}
	.p-row-title {
		color: inherit;
		text-decoration: none;
	}
</style>
