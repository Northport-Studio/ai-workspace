<script lang="ts">
	/*
	 * Field access: what the AI may read, for every source, table and column of the workspace. A change is saved at
	 * once and applies to every stat that has no choice of its own for that column.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { Banner, Button, ColumnAccessList, EmptyState, Icon, SettingsSection, Spinner, Toggle } from "@yard/shared/ui";
	import { type FieldAccessState, tableKey, tableName, tableSummary } from "#lib/insights/field-access.svelte.ts";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";

	interface Props {
		session: ProjectContext;
		/** What the AI may read, made by the workspace layout while this tab is open. */
		access: FieldAccessState;
	}

	let { session, access }: Props = $props();

	const workspace = $derived(session.project!);
	const canEdit = $derived(workspace.role !== "viewer");
	$effect(() => untrack(() => void access.load()));
</script>

<SettingsSection title="What the AI may read" description="For every table of your sources. A column set to “Only people” is shown to people in a stat, and its values are never sent to a model: the AI is told the column's name and type only. A stat can have its own choice, in its menu on Insights.">
	{#if !access.loaded}
		<div class="flex justify-center py-[24px]"><Spinner size={14} /></div>
	{:else if access.error}
		<Banner tone="red">The sources could not be read: {access.error}</Banner>
	{:else if access.sources.length === 0}
		<EmptyState title="No source connected">
			<span data-field-access-empty>Connect a database on Insights. Its tables are listed here once they were read, with personal columns set to “Only people”.</span>
			{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void goto(`/${session.orgSlug}/w/${workspace.slug}/insights`)}>Open Insights</Button>{/snippet}
		</EmptyState>
	{:else if !canEdit}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Viewers can read these choices. Changing them needs edit access to this workspace.</p>
	{/if}
</SettingsSection>

{#each access.sources as source (source.id)}
	<SettingsSection title={source.name} description={`${source.display}. ${source.tables.length} ${source.tables.length === 1 ? "table" : "tables"}.`}>
		{#snippet aside()}
			{#if canEdit}<Button variant="ghost" size="sm" loading={access.reading.has(source.id)} disabled={!session.runnerOnline} title={session.runnerOnline ? undefined : "The computer is offline: the tables are read from the workspace's box."} onclick={() => void access.readTables(source)}>Read tables again</Button>{/if}
		{/snippet}
		{#if source.tables.length === 0}
			<EmptyState title="Tables not read yet"><span>Read the tables to choose what the AI may read of them. They are read from the workspace's box, on your computer.</span></EmptyState>
		{:else}
			<div class="flex min-w-0 flex-col" data-field-access-source={source.name}>
				<div class="flex items-center justify-end pb-1 pr-3 text-(length:--text-sm)/(--lh) text-(--text-2)" aria-hidden="true">AI may see the table</div>
				<div class="flex min-w-0 flex-col divide-y divide-line rounded-(--r-3) border border-line">
					{#each source.tables as table (tableKey(table))}
						{@const open = access.isOpen(source, table)}
						<div class="flex min-w-0 flex-col" data-field-access-table={tableName(table)} data-table-visible={table.visible}>
							<div class="flex min-h-11 min-w-0 items-center gap-3 px-3">
								<button type="button" class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-(--r-2) border-none bg-transparent p-0 text-left text-fg" aria-expanded={open} onclick={() => access.toggle(source, table)}>
									<Icon name={open ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-(--text-2)" />
									<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh)">{tableName(table)}</span>
									<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{table.visible ? tableSummary(table) : "The AI is not told it exists"}</span>
								</button>
								<Toggle checked={table.visible} label={`AI may see the table ${tableName(table)}`} disabled={!canEdit} onchange={(visible) => void access.setTable(source, table, visible)} />
							</div>
							{#if open}
								<div class="min-w-0 border-t border-line px-3 pb-1 pl-9 max-sm:pl-3">
									{#if !table.visible}<p class="m-0 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">This table is turned off: the AI is not told it exists, and a stat that reads from it sends none of its columns. These choices apply again when it is turned on.</p>{/if}
									<ColumnAccessList columns={table.columns} label={`Columns of ${tableName(table)}`} disabled={!canEdit || !table.visible} onchange={(column, value) => void access.setColumn(source, table, column, value)} />
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</SettingsSection>
{/each}
