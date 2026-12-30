<script lang="ts">
	import type { SavedView } from "@yard/shared/contract";
	import { ContextMenu, Icon, SidebarGroup, SidebarItem, type ContextMenuItem } from "@yard/shared/ui";
	import type { ViewRow } from "./shell.svelte.ts";

	/**
	 * The sidebar's Saved views (plan F38): the starred and pinned views of the scope. A star un-stars; a row can be
	 * dragged to another place; its menu renames, duplicates, shares it with the project or deletes it.
	 */
	interface Props {
		rows: ViewRow[];
		/** There is a project to share with (the scope is one). */
		canShare: boolean;
		onstar: (view: SavedView, starred: boolean) => void;
		onrename: (view: SavedView, name: string) => void;
		onduplicate: (view: SavedView) => void;
		onshare: (view: SavedView) => void;
		ondelete: (view: SavedView) => void;
		onmove: (id: string, to: number) => void;
	}

	let { rows, canShare, onstar, onrename, onduplicate, onshare, ondelete, onmove }: Props = $props();

	// ui-state: the view being renamed in place, and its draft name
	let renaming = $state<{ id: string; name: string } | null>(null);
	// ui-state: the row being dragged, and the gap it would drop into
	let drag = $state<{ id: string; over: number } | null>(null);

	const menuOf = (view: SavedView): ContextMenuItem[] => [
		{ id: "star", label: view.starred ? "Unstar" : "Star", icon: "star" },
		{ id: "rename", label: "Rename", icon: "pencil", disabled: !view.canEdit },
		{ id: "duplicate", label: "Duplicate", icon: "copy" },
		{ id: "share", label: "Share to project", icon: "share-2", disabled: !canShare || view.ownerKind !== "user" },
		{ id: "sep", separator: true },
		{ id: "delete", label: "Delete", icon: "trash-2", danger: true, disabled: !view.canEdit },
	];

	function act(view: SavedView, id: string) {
		if (id === "star") onstar(view, !view.starred);
		else if (id === "rename") renaming = { id: view.id, name: view.name };
		else if (id === "duplicate") onduplicate(view);
		else if (id === "share") onshare(view);
		else if (id === "delete") ondelete(view);
	}

	function commit() {
		const r = renaming;
		renaming = null;
		const view = rows.find((row) => row.view.id === r?.id)?.view;
		const name = r?.name.trim();
		if (view && name && name !== view.name) onrename(view, name);
	}

	function drop(event: DragEvent) {
		event.preventDefault();
		if (drag) onmove(drag.id, drag.over);
		drag = null;
	}
</script>

{#if rows.length}
	<SidebarGroup label="Saved views">
		{#each rows as row, i (row.view.id)}
			{#if renaming?.id === row.view.id}
				<input
					class="p-input sm rename"
					aria-label="View name"
					bind:value={renaming.name}
					onblur={commit}
					onkeydown={(e) => {
						if (e.key === "Enter") commit();
						else if (e.key === "Escape") renaming = null;
					}}
				/>
			{:else}
				<ContextMenu items={menuOf(row.view)} label="View actions" onselect={(id) => act(row.view, id)}>
					<div
						class={["row", drag?.over === i && drag.id !== row.view.id && "over"]}
						role="listitem"
						draggable={row.view.canEdit}
						ondragstart={(e) => {
							drag = { id: row.view.id, over: i };
							e.dataTransfer?.setData("text/plain", row.view.name);
						}}
						ondragover={(e) => {
							if (!drag) return;
							e.preventDefault();
							drag = { ...drag, over: i };
						}}
						ondrop={drop}
						ondragend={() => (drag = null)}
					>
						<SidebarItem label={row.view.name} icon={row.view.app === "items" ? "square-check" : row.view.app === "runs" ? "play" : row.view.app === "chat" ? "messages-square" : "inbox"} href={row.href} active={row.current} />
						<button type="button" class={["p-ib", "star", row.view.starred && "on"]} aria-label={row.view.starred ? "Unstar" : "Star"} aria-pressed={row.view.starred} onclick={() => onstar(row.view, !row.view.starred)}>
							<Icon name="star" class="p-i" />
						</button>
					</div>
				</ContextMenu>
			{/if}
		{/each}
	</SidebarGroup>
{/if}

<style>
	.row {
		position: relative;
		display: flex;
		align-items: center;
	}
	.row :global(.p-nav-item) {
		flex: 1;
		min-width: 0;
	}
	.row.over {
		box-shadow: inset 0 2px 0 var(--accent);
	}
	.star {
		position: absolute;
		right: var(--s1);
		width: 22px;
		height: 22px;
		opacity: 0;
	}
	.row:hover .star,
	.star:focus-visible {
		opacity: 1;
	}
	.star.on :global(.p-i) {
		color: var(--warning);
		fill: currentColor;
	}
	.rename {
		margin: 1px 0;
	}
</style>
