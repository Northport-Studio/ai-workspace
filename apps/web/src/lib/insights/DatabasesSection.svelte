<script lang="ts">
	/*
	 * The workspace's databases (what stats ask): each with its name and address, how many stats use it, and Rename,
	 * "Read tables again" and Remove. The connection URL is sealed and never shown; only host, port and database are.
	 */
	import type { InsightSource } from "@yard/shared/contract";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, MonitorRow, TextField } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import { readSourceTables, removeSource, renameSource } from "./sources.ts";

	interface Props {
		sources: InsightSource[];
		loaded: boolean;
		canEdit: boolean;
		runnerOnline: boolean;
		toast: (text: string, tone?: "error") => void;
		/** A database was renamed, read again or removed: the list is read again. */
		onchanged: () => void;
	}

	let { sources, loaded, canEdit, runnerOnline, toast, onchanged }: Props = $props();

	let busy = $state<string | null>(null); // ui-state: the source a request is under way for
	let renaming = $state.raw<InsightSource | null>(null); // ui-state: the rename dialog is open for this source
	let name = $state(""); // ui-state: the rename dialog's draft
	let doomed = $state.raw<InsightSource | null>(null); // ui-state: the delete confirmation is open for this source

	const tablesText = (source: InsightSource) => (source.introspectedAt ? plural(source.tables.length, "table") : "Tables not read yet");
	const detail = (source: InsightSource) => `${source.display}. ${source.stats ? `Used by ${plural(source.stats, "stat")}` : "No stat uses it"}. ${tablesText(source)}.`;

	async function attempt(id: string, work: () => Promise<unknown>, done: string, failed: string) {
		busy = id;
		try {
			await work();
			toast(done);
			onchanged();
		} catch (err) {
			toast(`${failed}: ${(err as Error).message || "that did not work."}`, "error");
		} finally {
			busy = null;
		}
	}

	function rename() {
		const source = renaming;
		const next = name.trim();
		if (!source || !next) return;
		renaming = null;
		if (next === source.name) return;
		void attempt(source.id, () => renameSource(source.id, next), `Renamed to "${next}".`, `"${source.name}" was not renamed`);
	}

	const read = (source: InsightSource) => attempt(source.id, () => readSourceTables(source.id), `Read the tables of "${source.name}" again.`, `The tables of "${source.name}" could not be read`);
	const remove = (source: InsightSource) => attempt(source.id, () => removeSource(source.id), `Removed "${source.name}".`, `"${source.name}" was not removed`);
</script>

{#if !loaded}
	<p class="p-sm p-c3 db-loading" role="status">Loading the databases.</p>
{:else}
	{#each sources as source (source.id)}
		<MonitorRow icon="server" name={source.name} detail={detail(source)} data={{ "data-database-row": source.id, "data-database-name": source.name, "data-database-stats": String(source.stats) }}>
			{#snippet actions()}
				{#if canEdit}
					<Button
						variant="ghost"
						size="sm"
						disabled={busy !== null}
						onclick={() => {
							name = source.name;
							renaming = source;
						}}>Rename</Button
					>
					<Button variant="ghost" size="sm" loading={busy === source.id} disabled={busy !== null || !runnerOnline} title={runnerOnline ? undefined : "The computer is offline: the tables are read from the workspace's box."} onclick={() => void read(source)}>Read tables again</Button>
					<Button variant="ghost" size="sm" disabled={busy !== null} onclick={() => (doomed = source)}>Remove…</Button>
				{/if}
			{/snippet}
		</MonitorRow>
	{:else}
		<div class="db-none" data-monitors-none="databases">
			<EmptyState icon="database" title="No database connected">A stat asks a PostgreSQL database one read-only question. Connect one here, or from "Add", then "Stat" on a board.</EmptyState>
		</div>
	{/each}
{/if}

{#if renaming}
	<Modal width={420} label="Rename database" sheet onclose={() => (renaming = null)} data-database-dialog="rename">
		<DialogHeader title="Rename database" description="The name people pick it by when they add a stat. Its address stays the same." />
		<DialogBody>
			<TextField label="Name" value={name} autofocus oninput={(value) => (name = value)} onenter={rename} />
		</DialogBody>
		<DialogFooter>
			<Button onclick={() => (renaming = null)}>Cancel</Button>
			<Button variant="primary" disabled={!name.trim()} onclick={rename}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if doomed}
	{@const source = doomed}
	<ConfirmDialog
		title={`Remove "${source.name}"?`}
		body={source.stats
			? `${plural(source.stats, "stat")} ${source.stats === 1 ? "asks" : "ask"} this database. Their queries and results are removed with it, and their blocks on the boards say so until you delete them. The database itself is not touched.`
			: "No stat uses it. Its sealed address is deleted; the database itself is not touched."}
		confirmLabel="Remove database"
		tone="danger"
		onconfirm={() => {
			// Read before the dialog goes: `source` is the dialog's own, gone with `doomed`.
			const gone = source;
			doomed = null;
			void remove(gone);
		}}
		oncancel={() => (doomed = null)}
	/>
{/if}

<style>
	.db-loading {
		margin: 0;
		padding: var(--s3);
	}
	.db-none {
		padding: var(--s4);
	}
</style>
