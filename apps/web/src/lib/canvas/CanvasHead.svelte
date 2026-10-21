<script lang="ts">
	/*
	 * The head of a canvas opened as a page of its own: where it is listed (Canvases), its name, how many items it
	 * gathers, and its menu (Rename, Access…, Run all stats again, Delete…). A canvas is an item of the workspace, like
	 * a doc or a prototype: it is opened from Canvases, the sidebar or a doc it is placed in, not from tabs beside the docs.
	 */
	import { tick } from "svelte";
	import { goto } from "$app/navigation";
	import { ConfirmDialog, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { SheetAccessState, tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import SheetAccessDialog from "#lib/workspace/SheetAccessDialog.svelte";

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

	let menu = $state<HTMLElement | null>(null);
	let renaming = $state(false);
	let input = $state<HTMLInputElement | null>(null);
	let deleting = $state(false);
	let deleteBusy = $state(false);
	let access = $state.raw<SheetAccessState | null>(null);

	async function startRename() {
		menu = null;
		if (!canEdit) return;
		renaming = true;
		await tick();
		input?.focus();
		input?.select();
	}

	async function rename(value: string | null) {
		renaming = false;
		const id = sheet?.id;
		if (!id || !value || value === sheet?.name) return;
		await session.sheets?.rename(id, value).catch((err) => session.toast(errorText(err), "error"));
	}

	function renameKey(event: KeyboardEvent) {
		// Keys typed here are the name's, not the canvas's.
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			void rename((event.currentTarget as HTMLInputElement).value.trim() || null);
		} else if (event.key === "Escape") {
			event.preventDefault();
			renaming = false;
		}
	}

	function openAccess() {
		menu = null;
		if (!session.sheets || !sheet?.id) return;
		access = new SheetAccessState(session.sheets, sheet.id);
		void access.load();
	}

	async function remove() {
		const id = sheet?.id;
		if (!id || !session.sheets) return;
		deleteBusy = true;
		try {
			const gone = name;
			await goto(`${base}/canvases`);
			await session.sheets.remove(id);
			session.toast(`Deleted "${gone}". What it linked stays in the workspace.`);
			deleting = false;
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			deleteBusy = false;
		}
	}
</script>

<div class="flex h-full min-w-0 items-center gap-1.5 pl-1" data-canvas-head={sheet?.id ?? ""}>
	{#if !compact}
		<!-- The way up to every canvas: its icon alone, so the canvas's own name keeps the room. -->
		<a href="{base}/canvases" class="grid size-7 flex-none place-items-center rounded-control text-fg-muted no-underline transition-colors duration-150 hover:bg-surface-hover hover:text-fg" aria-label="Canvases" data-tip="Canvases" data-canvas-head-up>
			<Icon name="grid" size={16} />
		</a>
		<Icon name="chevron-right" size={14} class="flex-none text-fg-muted" />
	{/if}
	{#if renaming}
		<input
			bind:this={input}
			class="w-[200px] min-w-0 rounded-control border border-focus bg-surface px-2 py-0.5 text-body font-semibold text-fg"
			value={sheet?.name ?? ""}
			maxlength={60}
			aria-label="Canvas name"
			onkeydown={renameKey}
			onblur={(event) => void rename((event.currentTarget as HTMLInputElement).value.trim() || null)}
			data-canvas-rename
		/>
	{:else}
		<h1 class="m-0 min-w-[48px] truncate text-body font-semibold text-fg" title={name.length > 28 ? name : undefined} ondblclick={() => void startRename()} data-canvas-name>{name}</h1>
	{/if}
	{#if count !== undefined && !compact}
		<span class="flex-none whitespace-nowrap text-small text-fg-muted" data-canvas-count>{count === 1 ? "1 item" : `${count} items`}</span>
	{/if}
	{#if canEdit || canManage || stats}
		<button
			type="button"
			class="grid size-7 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"
			aria-label="Canvas menu"
			aria-haspopup="menu"
			aria-expanded={!!menu}
			onclick={(event) => (menu = menu ? null : event.currentTarget)}
			data-canvas-menu-button
		>
			<Icon name="dots" size={16} />
		</button>
	{/if}
</div>

{#if menu}
	<Menu anchor={menu} placement="bottom-start" width={210} label="Canvas {name}" onclose={() => (menu = null)}>
		{#if stats}
			<MenuItem onselect={() => ((menu = null), session.openTab?.runStats?.())}><span data-canvas-command="run-stats">Run all stats again</span></MenuItem>
			{#if canEdit || canManage}<MenuDivider />{/if}
		{/if}
		{#if canEdit}<MenuItem onselect={() => void startRename()}><span data-canvas-command="rename">Rename</span></MenuItem>{/if}
		{#if canManage}
			<MenuItem onselect={openAccess}><span data-canvas-command="access">Access…</span></MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((menu = null), (deleting = true))}><span data-canvas-command="delete">Delete…</span></MenuItem>
		{/if}
	</Menu>
{/if}

{#if access}
	<SheetAccessDialog {access} onclose={() => (access = null)} />
{/if}

{#if deleting}
	<ConfirmDialog
		title={`Delete "${name}"?`}
		body="It goes for everyone. What it linked from the workspace (notes, uploads, links, prototypes) stays there, in Uploads and in the docs and canvases that have it. Its own blocks are kept in the workspace history."
		confirmLabel="Delete canvas"
		tone="danger"
		busy={deleteBusy}
		onconfirm={() => void remove()}
		oncancel={() => (deleting = false)}
	/>
{/if}
