<script lang="ts">
	/* A board's Uploads (`<base>/b/<board>/uploads`): the board's document is opened as on its doc page. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/board/canvas-hold.ts";
	import { openBoardScreen, type BoardParts } from "#lib/board/screen.svelte.ts";
	import UploadsPage from "#lib/board/UploadsPage.svelte";
	import { UploadsState } from "#lib/board/uploads.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const boardId = $derived(page.params.board ?? "");

	// The board's first tab is its document; a board this person may not open is not found.
	const board = $derived(session.sheets?.boards.find((b) => b.id === boardId));
	const missing = $derived(!!session.sheets?.loaded && !board);
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);
	$effect(() => {
		const list = session.sheets;
		if (!list?.loaded || !board) return;
		const first = list.tabsOf(board.id)[0]?.id ?? null;
		untrack(() => {
			if (session.sheetId !== first) session.sheetId = first;
		});
	});

	let parts = $state.raw<BoardParts | null>(null);
	let uploads = $state.raw<UploadsState | null>(null);
	$effect(() => {
		if (!board || !session.sheets?.loaded) return;
		void session.sheetId;
		void viewer;
		const opened = untrack(() => {
			session.setView("canvas");
			const canvas = holdCanvas(session.canvasHost, viewer, () => new CanvasState(session.canvasHost));
			const screen = openBoardScreen(session, canvas.state, { base, onUploads: true });
			return { canvas, screen };
		});
		parts = opened.screen.parts;
		uploads = new UploadsState(session, opened.screen.parts.board, opened.screen.parts.chats);
		return () => {
			opened.screen.dispose();
			opened.canvas.release();
			parts = null;
			uploads = null;
		};
	});
</script>

<svelte:head><title>Uploads · {board?.name ?? "Board"}</title></svelte:head>

{#if missing}
	<div class="grid flex-1 place-items-center p-6 text-body text-fg-muted" data-uploads-state="missing">This board is not there, or you cannot open it.</div>
{:else if parts && uploads}
	<UploadsPage {session} {parts} {uploads} />
{:else}
	<div class="grid flex-1 place-items-center"><Spinner size={16} /></div>
{/if}
