<script lang="ts">
	import { formatBytes, timeAgo } from "@yard/shared";
	import { BulkBar, ConfirmDialog, EmptyState, Icon, Table, TextField, type Selection, type TableColumn } from "@yard/shared/ui";
	import type { PurgeConfirm, TrashRow } from "./trash.svelte.ts";

	/**
	 * A project's Trash (A12): what was moved there, from where, by whom and how long it is kept. Restore puts an
	 * entry back where it was (a Yard object where its kind lives); Delete forever asks first, and past 20 entries asks
	 * for the count to be typed. Stateless: `TrashState` holds the list, the selection and the confirm.
	 */
	let {
		rows,
		selection,
		keptDays,
		now = Date.now(),
		loading = false,
		loaded = true,
		busy = false,
		error = null,
		confirm = null,
		confirmReady = false,
		onselectionchange,
		onrestore,
		onpurge,
		onempty,
		ontype,
		onconfirm,
		oncancel,
		onclear,
	}: {
		rows: TrashRow[];
		selection: Selection;
		keptDays: number;
		now?: number;
		loading?: boolean;
		loaded?: boolean;
		busy?: boolean;
		error?: string | null;
		confirm?: PurgeConfirm | null;
		confirmReady?: boolean;
		onselectionchange: (selection: Selection) => void;
		onrestore: (ids: string[]) => void;
		onpurge: (ids: string[]) => void;
		onempty: () => void;
		ontype: (text: string) => void;
		onconfirm: () => void;
		oncancel: () => void;
		onclear: () => void;
	} = $props();

	const columns: TableColumn[] = [
		{ key: "name", label: "Name" },
		{ key: "from", label: "Was in" },
		{ key: "trashed", label: "Moved to Trash", width: "170px" },
		{ key: "kept", label: "Kept until", width: "110px", align: "end" },
		{ key: "actions", label: "", width: "92px", align: "end" },
	];

	const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
	const folderOf = (from: string) => (from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "Files");
	const purgeName = $derived(confirm ? (confirm.ids.length === 1 ? (rows.find((r) => r.id === confirm!.ids[0])?.name ?? "this item") : `${confirm.ids.length} items`) : "");
</script>

<div class="trash">
	<div class="p-toolbar sm bar">
		<Icon name="trash-2" size="sm" />
		<span>Kept {keptDays} days, then deleted for good</span>
		<span class="p-grow"></span>
		<button type="button" class="p-btn sm danger-ghost" disabled={!rows.length || busy} onclick={onempty} data-trash-empty>Empty Trash</button>
	</div>

	<BulkBar
		count={selection.ids.length}
		actions={[
			{ id: "restore", label: "Restore", icon: "archive-restore", disabled: busy },
			{ id: "purge", label: "Delete forever", icon: "trash", danger: true, disabled: busy },
		]}
		onaction={(id) => (id === "restore" ? onrestore(selection.ids) : onpurge(selection.ids))}
		{onclear}
	/>

	{#if error}
		<div class="p-alert danger" role="alert"><div class="p-alert-title">The trash could not be read</div><div>{error}</div></div>
	{:else if !loaded && loading}
		<div class="p-c3 pad">Reading the trash…</div>
	{:else if !rows.length}
		<EmptyState title="Trash is empty" icon="trash-2">What you move to Trash from Files waits here for {keptDays} days.</EmptyState>
	{:else}
		<Table {columns} {rows} {selection} {onselectionchange} checkable multi label="Trash" data-trash-table>
			{#snippet cell(row, column)}
				{#if column.key === "name"}
					<span class="p-tname">
						<Icon name={row.bundle ? "box" : row.dir ? "folder" : "file"} size="sm" />
						<span class="p-ell">{row.name}</span>
						{#if row.size !== null && !row.dir}<span class="p-tname-aux">{formatBytes(row.size)}</span>{/if}
					</span>
				{:else if column.key === "from"}
					<span class="p-mono p-ell" title={row.from}>{folderOf(row.from)}</span>
				{:else if column.key === "trashed"}
					{timeAgo(row.trashedAt, { now })}{#if row.by}<span class="p-c3">{` · ${row.by}`}</span>{/if}
				{:else if column.key === "kept"}
					{day.format(Date.parse(row.keptUntil))}
				{:else}
					<button type="button" class="p-btn sm ghost" disabled={busy} onclick={() => onrestore([row.id])} data-trash-restore={row.id}>Restore</button>
				{/if}
			{/snippet}
		</Table>
	{/if}
</div>

{#if confirm}
	<ConfirmDialog
		title="Delete {purgeName} forever?"
		body={confirm.typed ? `This deletes ${confirm.ids.length} items for everyone in the project. You can not undo this. Type ${confirm.ids.length} to go on.` : "This deletes it for everyone in the project. You can not undo this."}
		confirmLabel="Delete forever"
		tone="danger"
		{busy}
		confirmDisabled={!confirmReady}
		{onconfirm}
		{oncancel}
		data-trash-confirm=""
	>
		{#if confirm.typed}
			<TextField value={confirm.text} oninput={ontype} label="How many" placeholder={String(confirm.ids.length)} autofocus onenter={onconfirm} />
		{/if}
	</ConfirmDialog>
{/if}

<style>
	.trash {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		overflow: auto;
	}
	.bar {
		gap: 8px;
		padding: 6px 12px;
		border-bottom: 1px solid var(--line);
		color: var(--text-2);
	}
	.pad {
		padding: 12px 16px;
	}
</style>
