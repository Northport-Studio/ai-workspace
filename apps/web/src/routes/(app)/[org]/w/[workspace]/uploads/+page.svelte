<script lang="ts">
	/* The workspace's Uploads (`<base>/uploads`, `?board=<id>` for a board other than the first): the document is opened as on its doc page. */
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
	const boardParam = $derived(page.url.searchParams.get("board") ?? "first");

	// The board's first tab is its document; a board this person may not open is not found.
	const board = $derived(boardParam === "first" ? session.sheets?.firstBoard : session.sheets?.boards.find((b) => b.id === boardParam));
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

<svelte:head><title>Uploads</title></svelte:head>

{#if missing}
	<div class="grid flex-1 place-items-center p-6 text-body text-fg-muted" data-uploads-state="missing">These uploads are not there, or you cannot open them.</div>
{:else if parts && uploads}
	<UploadsPage {session} {parts} {uploads} />
{:else}
	<div class="grid flex-1 place-items-center"><Spinner size={16} /></div>
{/if}
