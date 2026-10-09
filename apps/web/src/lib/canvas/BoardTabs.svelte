<script lang="ts">
	/*
	 * The workspace's boards as tabs on the left of the bottom bar: pick one, "+" for a new one, double-click to
	 * rename, and each tab's menu for its access, order and deleting. Away from the board (the files, a project) a tab
	 * goes to that board.
	 */
	import { goto } from "$app/navigation";
	import { ConfirmDialog } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { SheetAccessState } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import SheetAccessDialog from "./SheetAccessDialog.svelte";
	import SheetTabs, { type SheetTab } from "./SheetTabs.svelte";

	interface Props {
		session: WorkspaceSession;
		/** The board is on screen: a tab switches the sheet in place, and the open one is marked. */
		onBoard: boolean;
		/** The workspace's address, the board's. */
		base: string;
	}

	let { session, onBoard, base }: Props = $props();

	const sheets = $derived(session.sheets);
	const tabs = $derived<SheetTab[]>(
		sheets?.items.length
			? sheets.items.map((sheet) => ({ id: sheet.id, name: sheet.id === null && sheet.name === "Canvas" ? "Board" : sheet.name, restricted: sheet.access === "restricted", canEdit: sheet.id !== null && sheet.role !== "viewer" && session.canEdit, canManage: sheet.canManage && session.canEdit }))
			: [{ id: null, name: "Board", restricted: false, canEdit: false, canManage: false }],
	);
	let renaming = $state<string | null>(null);
	let creating = $state(false);
	let access = $state.raw<SheetAccessState | null>(null);
	let deleting = $state.raw<{ id: string; name: string } | null>(null);
	let deleteBusy = $state(false);

	function select(id: string | null) {
		if (onBoard) session.openSheet(id);
		else void goto(id ? `${base}?sheet=${encodeURIComponent(id)}` : base);
	}

	async function create() {
		const list = sheets;
		if (!list || creating) return;
		creating = true;
		try {
			const sheet = await list.create(`Board ${list.items.length + 1}`);
			// Named like a spreadsheet's new sheet; a double-click on its tab renames it.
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

	function openAccess(id: string) {
		if (!sheets) return;
		const state = new SheetAccessState(sheets, id);
		void state.load();
		access = state;
	}

	async function remove() {
		const doomed = deleting;
		if (!doomed || !sheets) return;
		deleteBusy = true;
		try {
			if (session.sheetId === doomed.id) session.openSheet(null);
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
	active={onBoard ? session.sheetId : undefined}
	canCreate={session.canEdit && !creating && !!sheets}
	{renaming}
	onselect={select}
	oncreate={() => void create()}
	onrenamestart={(id) => (renaming = id)}
	onrename={(id, name) => void rename(id, name)}
	onmove={(id, by) => void sheets?.move(id, by).catch((err) => session.toast(errorText(err), "error"))}
	onaccess={openAccess}
	ondelete={(id) => (deleting = { id, name: sheets?.byId(id)?.name ?? "this board" })}
	count={onBoard ? session.boardCount : undefined}
/>

{#if access}
	<SheetAccessDialog {access} onclose={() => (access = null)} />
{/if}

{#if deleting}
	<ConfirmDialog
		title={`Delete "${deleting.name}"?`}
		body="It goes for everyone, with its blocks. Blocks of it shown on other boards turn into “Removed” placeholders there. Its files stay in the workspace history."
		confirmLabel="Delete board"
		tone="danger"
		busy={deleteBusy}
		onconfirm={() => void remove()}
		oncancel={() => (deleting = null)}
	/>
{/if}
