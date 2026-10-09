<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { ConfirmDialog } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import SheetAccessDialog from "#lib/canvas/SheetAccessDialog.svelte";
	import SheetTabs, { type SheetTab } from "#lib/canvas/SheetTabs.svelte";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import { errorText } from "#lib/state/nav.ts";
	import { SheetAccessState } from "#lib/state/sheets.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	let canvas = $state.raw<CanvasState | null>(null);

	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	// The sheet in the address. One this person may not see (or that is gone) falls back to the first sheet, once the
	// list says so; until then nothing is opened, so the first sheet does not flash up on the way.
	const wanted = $derived(page.url.searchParams.get("sheet"));
	const sheets = $derived(session.sheets);
	const settled = $derived(!wanted || !!sheets?.loaded || !!sheets?.error);
	$effect(() => {
		const id = wanted;
		const list = session.sheets;
		if (!settled) return;
		untrack(() => {
			const known = id && list?.loaded ? list.byId(id) : undefined;
			if (id && !known) {
				if (list?.loaded) session.openSheet(null);
				else session.sheetId = null;
				return;
			}
			if (session.sheetId !== (id ?? null)) session.sheetId = id ?? null;
		});
	});
	// The open sheet was deleted, or this person lost it: back to the first one.
	$effect(() => {
		const list = session.sheets;
		if (!list?.loaded || session.sheetId === null || list.byId(session.sheetId)) return;
		untrack(() => {
			session.toast("That board is no longer there for you. Showing the first board.");
			session.openSheet(null);
		});
	});

	// One canvas per sheet (the layout only renders it for a ready workspace), opened again when the person's right
	// to edit changes so the document is joined with the new right.
	$effect(() => {
		void viewer;
		void session.sheetId;
		if (!settled) return;
		const state = untrack(() => new CanvasState(session.canvasHost));
		// The projects rail floats over the board's left edge (56px, 12px in): blocks start clear of it.
		state.coverLeft = 80;
		canvas = state;
		const release = untrack(() => {
			session.setView("canvas");
			return session.bindCanvas({ select: (ids) => state.select(ids), titleOf: (block) => state.titleOf(block), block: (id) => state.byId.get(id), blocks: () => state.blocks, addNote: () => void state.addNote(), addTree: () => void state.addTree() });
		});
		return () => {
			release();
			state.destroy();
			canvas = null;
		};
	});

	// What is pinned on this sheet, for the chat's context line and "Create spec" (pins are each sheet's own).
	$effect(() => {
		const state = canvas;
		if (!state || state.sync !== "synced") return;
		// A pinned repository (or a file of one) brings its repository: "Create spec" shows it checked.
		const pinned = state.pinned.map((block) => ({ id: block.id, label: state.titleOf(block) || "Untitled", ...((block.type === "repo" || block.type === "code") && block.repoId ? { repoId: block.repoId } : {}) }));
		untrack(() => {
			const now = session.pinned;
			if (now.length !== pinned.length || now.some((entry, i) => entry.id !== pinned[i]!.id || entry.label !== pinned[i]!.label || entry.repoId !== pinned[i]!.repoId)) session.pinned = pinned;
		});
	});

	// Something asked for a block to be shown here (a chat log that was just put on the canvas): select it and bring it into view once the document has it.
	$effect(() => {
		const wanted = session.focusRequest;
		const state = canvas;
		if (!wanted || !state || state.sync !== "synced" || !state.byId.has(wanted)) return;
		untrack(() => {
			session.focusRequest = null;
			if (session.focusKeepsSelection) state.revealBlock(wanted);
			else state.focusBlock(wanted);
		});
	});

	// "New note" was asked for from another view (the command palette): add it once the document can take it.
	$effect(() => {
		const state = canvas;
		if (!session.noteRequest || !state || state.sync !== "synced") return;
		untrack(() => {
			session.noteRequest = false;
			state.addNote();
		});
	});

	// ── Sheet tabs ─────────────────────────────────────────────────────
	const tabs = $derived<SheetTab[]>(
		(sheets?.items ?? []).map((sheet) => ({ id: sheet.id, name: sheet.id === null && sheet.name === "Canvas" ? "Board" : sheet.name, restricted: sheet.access === "restricted", canEdit: sheet.id !== null && sheet.role !== "viewer" && session.canEdit, canManage: sheet.canManage && session.canEdit })),
	);
	let renaming = $state<string | null>(null);
	let creating = $state(false);
	let access = $state.raw<SheetAccessState | null>(null);
	let deleting = $state.raw<{ id: string; name: string } | null>(null);
	let deleteBusy = $state(false);

	async function create() {
		const list = sheets;
		if (!list || creating) return;
		creating = true;
		try {
			const sheet = await list.create(`Board ${list.items.length + 1}`);
			// Named like a spreadsheet's new sheet; a double-click on its tab renames it.
			session.openSheet(sheet.id);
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

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-view="canvas" data-sheet={session.sheetId ?? "first"}>
	<div class="relative min-h-0 min-w-0 flex-1">
		<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
		{#key canvas}
			{#if canvas}<WorkspaceCanvas {canvas} />{/if}
		{/key}
	</div>
	{#if tabs.length}
		<SheetTabs
			{tabs}
			active={session.sheetId}
			canCreate={session.canEdit && !creating}
			{renaming}
			onselect={(id) => session.openSheet(id)}
			oncreate={() => void create()}
			onrenamestart={(id) => (renaming = id)}
			onrename={(id, name) => void rename(id, name)}
			onmove={(id, by) => void sheets?.move(id, by).catch((err) => session.toast(errorText(err), "error"))}
			onaccess={openAccess}
			ondelete={(id) => (deleting = { id, name: sheets?.byId(id)?.name ?? "this board" })}
			count={canvas?.topLevel.length}
			onfind={() => document.querySelector<HTMLButtonElement>("[data-top-search]")?.click()}
		/>
	{/if}
</div>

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
