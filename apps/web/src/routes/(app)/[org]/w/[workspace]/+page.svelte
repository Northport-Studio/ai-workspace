<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { ViewTabs } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { workspaceTabs } from "#lib/workspace/views.svelte.ts";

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

	// The open board's tab in the bottom bar says how many blocks it shows.
	$effect(() => {
		const count = canvas?.topLevel.length;
		untrack(() => (session.boardCount = count));
	});
	$effect(() => () => (session.boardCount = undefined));

	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const tabsList = $derived(workspaceTabs(base, session.sheetId));
</script>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-view="canvas" data-sheet={session.sheetId ?? "first"}>
	<div class="relative min-h-0 min-w-0 flex-1">
		<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
		{#key canvas}
			{#if canvas}
				<WorkspaceCanvas {canvas}>
					{#snippet tabs()}<ViewTabs tabs={tabsList} value="board" label="Workspace views" compact={viewport.phone} />{/snippet}
				</WorkspaceCanvas>
			{/if}
		{/key}
	</div>
</div>
