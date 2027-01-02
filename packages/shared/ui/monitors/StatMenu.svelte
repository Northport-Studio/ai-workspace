<script lang="ts">
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import type { MenuPoint } from "../controls/context-menu.ts";
	import Icon from "../Icon.svelte";
	import ColumnAccessList, { type AccessColumn, type ColumnAccess } from "./ColumnAccessList.svelte";

	interface Props {
		/** The "more" button the menu hangs from. */
		anchor: HTMLElement | null;
		/** A right-click's pointer: the menu opens there. */
		point?: MenuPoint | null;
		/** The stat's title, as the menu's name. */
		title: string;
		/** The columns of the stat's last result; empty before it ran. */
		columns: AccessColumn[];
		/** The person may change the stat. Without it the menu only shows. */
		canEdit?: boolean;
		/** The stat has a query to edit. */
		hasQuery?: boolean;
		onedit: () => void;
		/** "Run again": the approved query, now. Absent, it is not offered. */
		onrun?: () => void;
		/** How often the stat runs by itself, and the choices. */
		refresh?: { minutes: number | null; options: { minutes: number | null; label: string }[]; onchange: (minutes: number | null) => void };
		/** Delete the stat (the caller asks first). */
		ondelete?: () => void;
		/** A column's select changed: applies to this stat at once. */
		onaccess: (column: string, access: ColumnAccess) => void;
		/** "All tables in Settings": the Field access setting. */
		onsettings: () => void;
		onclose: () => void;
	}

	let { anchor, point, title, columns, canEdit = false, hasQuery = true, onedit, onrun, refresh, ondelete, onaccess, onsettings, onclose }: Props = $props();
</script>

<!-- A stat's "more": its query, what the AI may read of its columns, and the way to the setting for every table. -->
<Menu {anchor} {point} placement="bottom-end" width={336} label={title} {onclose}>
	<div class="flex min-w-0 flex-col" data-stat-menu>
		<MenuItem disabled={!canEdit || !hasQuery} onselect={onedit}>
			{#snippet leading()}<Icon name="pencil" size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span data-stat-menu-item="edit">Edit the query</span>
		</MenuItem>
		{#if onrun}
			<MenuItem disabled={!canEdit || !hasQuery} onselect={onrun}>
				{#snippet leading()}<Icon name="play" size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span data-stat-menu-item="run">Run again</span>
			</MenuItem>
		{/if}
		{#if refresh}
			<MenuDivider />
			{#each refresh.options as option (option.label)}
				<MenuItem disabled={!canEdit} checked={refresh.minutes === option.minutes} onselect={() => refresh.onchange(option.minutes)}><span data-stat-refresh={option.minutes ?? "manual"}>{option.label}</span></MenuItem>
			{/each}
		{/if}
		<MenuDivider />
		<div class="flex min-w-0 flex-col gap-1 px-2.5 pb-1 pt-1">
			<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">What the AI may read</h3>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Per column of this stat. “Only people” shows the values here and gives the model the column name only.</p>
			{#if columns.length}
				<div class="max-h-[min(300px,36vh)] min-w-0 overflow-y-auto">
					<ColumnAccessList {columns} label="Columns of {title}" disabled={!canEdit} onchange={onaccess} />
				</div>
			{:else}
				<p class="m-0 py-1 text-(length:--text-sm)/(--lh) text-fg" data-stat-menu-empty>This stat has no result yet. Its columns are listed here after its first run.</p>
			{/if}
		</div>
		<MenuDivider />
		<MenuItem onselect={onsettings}>
			{#snippet leading()}<Icon name="settings" size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span data-stat-menu-item="settings">All tables in Settings</span>
		</MenuItem>
		{#if ondelete}
			<MenuItem tone="danger" disabled={!canEdit} onselect={ondelete}>
				{#snippet leading()}<Icon name="trash" size={16} class="flex-none" />{/snippet}
				<span data-stat-menu-item="delete">Delete stat…</span>
			</MenuItem>
		{/if}
	</div>
</Menu>
