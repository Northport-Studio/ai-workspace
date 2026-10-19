<script lang="ts">
	/*
	 * The workspace's canvases as tabs, on a strip along the bottom of a canvas (or a row of their own over a phone's tools), the workspace's own document
	 * first: pick one, "+" for a new canvas, double-click to rename, and each tab's menu for its name, order and deleting. Who may open a canvas is its menu's "Access…".
	 */
	import { goto } from "$app/navigation";
	import { ConfirmDialog } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { SheetAccessState, tabName } from "#lib/state/sheets.svelte.ts";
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
	let renaming = $state<string | null>(null);
	let creating = $state(false);
	let deleting = $state.raw<{ id: string; name: string } | null>(null);
	let deleteBusy = $state(false);
	let access = $state.raw<SheetAccessState | null>(null);

	function openAccess(id: string) {
		if (!sheets) return;
		access = new SheetAccessState(sheets, id);
		void access.load();
	}

	function select(id: string | null) {
		if (onCanvas) session.openSheet(id);
		else void goto(id ? `${base}?sheet=${encodeURIComponent(id)}` : base);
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

	async function rename(id: string, name: string | null) {
		renaming = null;
		const sheet = sheets?.byId(id);
		if (!sheet || !name || name === sheet.name) return;
		await sheets!.rename(id, name).catch((err) => session.toast(errorText(err), "error"));
	}

	async function remove() {
		const doomed = deleting;
		if (!doomed || !sheets) return;
		deleteBusy = true;
		try {
			// The open canvas goes: the workspace's own document takes over.
			if (session.sheetId === doomed.id) session.openSheet(tabs.find((tab) => tab.id !== doomed.id)?.id ?? null);
			await sheets.remove(doomed.id);
			session.toast(`Deleted "${doomed.name}". Its blocks are kept in the workspace history.`);
			deleting = null;
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			deleteBusy = false;
		}
	}
</script>

<SheetTabs
	{tabs}
	{dock}
	active={onCanvas ? session.sheetId : undefined}
	canCreate={session.canEdit && !creating && !!sheets}
	{renaming}
	onselect={select}
	oncreate={() => void create()}
	onrenamestart={(id) => (renaming = id)}
	onrename={(id, name) => void rename(id, name)}
	onmove={(id, by) => void sheets?.move(id, by).catch((err) => session.toast(errorText(err), "error"))}
	onaccess={openAccess}
	ondelete={(id) => (deleting = { id, name: sheets?.byId(id)?.name ?? "this canvas" })}
	count={onCanvas ? session.tabBlockCount : undefined}
	onrunstats={onCanvas && session.canEdit && session.openTab?.runStats && session.openTab.blocks().some((block) => block.type === "stat") ? () => session.openTab?.runStats?.() : undefined}
/>

{#if access}
	<SheetAccessDialog {access} onclose={() => (access = null)} />
{/if}

{#if deleting}
	<ConfirmDialog
		title={`Delete "${deleting.name}"?`}
		body="It goes for everyone, with its blocks. Blocks of it shown on other canvases turn into “Removed” placeholders there. Its files stay in the workspace history."
		confirmLabel="Delete canvas"
		tone="danger"
		busy={deleteBusy}
		onconfirm={() => void remove()}
		oncancel={() => (deleting = null)}
	/>
{/if}
