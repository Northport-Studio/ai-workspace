<script lang="ts">
	/*
	 * The head of a canvas opened as a page of its own: where it is listed (Canvases), its name, how many items it
	 * gathers, and its menu (Rename, Run all stats again, Delete…). A canvas is an item of the workspace, like
	 * a doc or a prototype: it is opened from Canvases, the sidebar or a doc it is placed in, not from tabs beside the docs.
	 */
	import { tick } from "svelte";
	import { goto } from "$app/navigation";
	import { Button, ConfirmDialog, Icon, IconButton, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { tabName } from "#lib/format/sheets.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { SheetActions } from "./sheet-actions.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The workspace's address. */
		base: string;
		/** A phone: the name and the menu only. */
		compact?: boolean;
	}

	let { session, base, compact = false }: Props = $props();

	const sheet = $derived(session.sheet);
	const name = $derived(sheet ? tabName(sheet) : "Canvas");
	const canEdit = $derived(!!sheet?.id && sheet.role !== "viewer" && session.canEdit);
	const canManage = $derived(!!sheet?.canManage && session.canEdit);
	const count = $derived(session.tabBlockCount);
	const stats = $derived(session.canEdit && !!session.openTab?.runStats && !!session.openTab.blocks().some((block) => block.type === "stat"));

	let menu = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	let input = $state<HTMLInputElement | null>(null); // ui-state: the rename field's element
	const actions = $derived(
		new SheetActions(session, {
		// Off the canvas before it goes: to every canvas.
		beforeDelete: () => goto(`${base}/canvases`),
		deleted: (gone) => `Deleted "${gone}". What it linked stays in the workspace.`,
		}),
	);
	const renaming = $derived(!!sheet?.id && actions.renaming === sheet.id);

	async function startRename() {
		menu = null;
		if (!canEdit || !sheet?.id) return;
		actions.startRename(sheet.id);
		await tick();
		input?.focus();
		input?.select();
	}

	function rename(value: string | null) {
		if (sheet?.id) void actions.rename(sheet.id, value);
	}

	function renameKey(event: KeyboardEvent) {
		// Keys typed here are the name's, not the canvas's.
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			rename((event.currentTarget as HTMLInputElement).value.trim() || null);
		} else if (event.key === "Escape") {
			event.preventDefault();
			actions.cancelRename();
		}
	}
</script>

<div class={["flex h-full min-w-0 flex-1 items-center", compact ? "gap-2 pl-1" : "gap-3"]} data-canvas-head={sheet?.id ?? ""}>
	{#if !compact}
		<!-- The way up to every canvas: its icon alone, so the canvas's own name keeps the room. -->
		<a href="{base}/canvases" class="-mr-2 grid size-8 flex-none place-items-center rounded-control text-fg-muted no-underline transition-colors duration-150 hover:bg-surface-hover hover:text-fg" aria-label="All sheets" data-tip="All sheets" data-canvas-head-up>
			<Icon name="chevron-left" size={16} />
		</a>
	{/if}
	{#if renaming}
		<input
			bind:this={input}
			class={["w-[240px] min-w-0 rounded-control border border-focus bg-surface px-2 font-bold text-fg", compact ? "text-body" : "text-h2"]}
			value={sheet?.name ?? ""}
			maxlength={60}
			aria-label="Canvas name"
			onkeydown={renameKey}
			onblur={(event) => renaming && rename((event.currentTarget as HTMLInputElement).value.trim() || null)}
			data-canvas-rename
		/>
	{:else}
		<h1 class={["m-0 min-w-[48px] truncate font-bold text-fg", compact ? "text-body" : "text-h2"]} title={name} ondblclick={() => void startRename()} data-canvas-name>{name}</h1>
	{/if}
	{#if !compact}<span class="flex-none text-small text-fg-muted">Sheet</span>{/if}
	{#if count !== undefined && !compact}
		<span class="flex-none whitespace-nowrap text-small text-fg-muted" data-canvas-count>{count === 1 ? "1 item" : `${count} items`}</span>
	{/if}
	<span class="flex-1"></span>
	{#if !compact && session.canEdit}
		<!-- A sheet is open to everyone in the workspace: Share is the workspace's Share dialog (who has access, invite, the link). -->
		<span class="flex-none" data-canvas-share><Button title="Everyone in the workspace can open this sheet: invite people to the workspace" onclick={() => (shareRequest.open = true)}><Icon name="users" size={16} />Share</Button></span>
	{/if}
	{#if canEdit || canManage || stats}
		<IconButton label="More sheet actions" variant={compact ? "bare" : "outline"} size={compact ? 44 : 36} haspopup="menu" expanded={!!menu} onclick={(event) => (menu = menu ? null : (event.currentTarget as HTMLElement))} data-canvas-menu-button><Icon name="dots" size={16} /></IconButton>
	{/if}
</div>

{#if menu}
	<Menu anchor={menu} placement="bottom-end" width={210} label="Sheet {name}" onclose={() => (menu = null)}>
		{#if stats}
			<MenuItem onselect={() => ((menu = null), session.openTab?.runStats?.())}><span data-canvas-command="run-stats">Run all stats again</span></MenuItem>
			{#if canEdit || canManage}<MenuDivider />{/if}
		{/if}
		{#if canEdit}<MenuItem onselect={() => void startRename()}><span data-canvas-command="rename">Rename</span></MenuItem>{/if}
		{#if canManage}
			<MenuItem tone="danger" onselect={() => ((menu = null), sheet?.id && actions.askDelete(sheet.id, name))}><span data-canvas-command="delete">Delete…</span></MenuItem>
		{/if}
	</Menu>
{/if}


{#if actions.deleting}
	<ConfirmDialog
		title={`Delete "${actions.deleting.name}"?`}
		body="It goes for everyone. What it linked from the workspace (notes, uploads, links, prototypes) stays there, in Uploads and in the docs and canvases that have it. Its own blocks are kept in the workspace history."
		confirmLabel="Delete canvas"
		tone="danger"
		busy={actions.deleteBusy}
		onconfirm={() => void actions.confirmDelete()}
		oncancel={() => actions.cancelDelete()}
	/>
{/if}
