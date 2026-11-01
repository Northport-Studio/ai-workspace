<script lang="ts">
	/*
	 * The workspace's canvases as tabs, on a strip along the bottom of a canvas (or a row of their own over a phone's tools), the workspace's own document
	 * first: pick one, "+" for a new canvas, double-click to rename, and each tab's menu for its name, order and deleting. Who may open a canvas is its menu's "Access…".
	 */
	import { goto } from "$app/navigation";
	import { ConfirmDialog } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { SheetActions } from "./sheet-actions.svelte.ts";
	import SheetAccessDialog from "#lib/workspace/SheetAccessDialog.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import SheetTabs, { type SheetTab } from "./SheetTabs.svelte";

	interface Props {
		session: WorkspaceSession;
		/** A canvas is on screen: a tab switches the sheet in place, and the open one is marked. */
		onCanvas: boolean;
		/** The workspace's address. */
		base: string;
		/** On the strip along the bottom of a canvas (`SheetTabs`' `dock`). */
		dock?: boolean;
	}

	let { session, onCanvas, base, dock = false }: Props = $props();

	const sheets = $derived(session.sheets);
	const tabs = $derived<SheetTab[]>(
		sheets?.items.length
			? [sheets.byId(null)!, ...sheets.canvases].filter(Boolean).map((sheet) => ({ id: sheet.id, name: tabName(sheet), canEdit: sheet.id !== null && sheet.role !== "viewer" && session.canEdit, canManage: sheet.canManage && session.canEdit, investigation: sheet.kind === "investigation" }))
			: [{ id: null, name: tabName({ id: null, name: "" }), canEdit: false, canManage: false }],
	);
	let creating = $state(false);
	const actions = $derived(
		new SheetActions(session, {
		// The open canvas goes: the workspace's own document takes over.
		beforeDelete: (id) => {
			if (session.sheetId === id) session.openSheet(tabs.find((tab) => tab.id !== id)?.id ?? null);
		},
		deleted: (name) => `Deleted "${name}". Its blocks are kept in the workspace history.`,
		}),
	);

	function select(id: string | null) {
		if (onCanvas) session.openSheet(id);
		else void goto(`${base}/canvases/${encodeURIComponent(id ?? "main")}`);
	}

	async function create() {
		const list = sheets;
		if (!list || creating) return;
		creating = true;
		try {
			// Named like a spreadsheet's new sheet; a double-click on its tab renames it.
			const sheet = await list.create(`Canvas ${tabs.length}`);
			select(sheet.id);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			creating = false;
		}
	}
</script>

<SheetTabs
	{tabs}
	{dock}
	active={onCanvas ? session.sheetId : undefined}
	canCreate={session.canEdit && !creating && !!sheets}
	renaming={actions.renaming}
	onselect={select}
	oncreate={() => void create()}
	onrenamestart={(id) => actions.startRename(id)}
	onrename={(id, name) => void actions.rename(id, name)}
	onmove={(id, by) => void sheets?.move(id, by).catch((err) => session.toast(errorText(err), "error"))}
	onaccess={(id) => actions.openAccess(id)}
	ondelete={(id) => actions.askDelete(id)}
	count={onCanvas ? session.tabBlockCount : undefined}
	onrunstats={onCanvas && session.canEdit && session.openTab?.runStats && session.openTab.blocks().some((block) => block.type === "stat") ? () => session.openTab?.runStats?.() : undefined}
/>

{#if actions.access}
	<SheetAccessDialog access={actions.access} onclose={() => actions.closeAccess()} />
{/if}

{#if actions.deleting}
	<ConfirmDialog
		title={`Delete "${actions.deleting.name}"?`}
		body="It goes for everyone, with its blocks. Blocks of it shown on other canvases turn into “Removed” placeholders there. Its files stay in the workspace history."
		confirmLabel="Delete canvas"
		tone="danger"
		busy={actions.deleteBusy}
		onconfirm={() => void actions.confirmDelete()}
		oncancel={() => actions.cancelDelete()}
	/>
{/if}
