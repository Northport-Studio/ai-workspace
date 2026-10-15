<script lang="ts">
	/*
	 * A prototype's page (`<base>/prototypes/<block>`, `?screen=<id>` for one screen large, `?board=<id>` for a board other than the first). The board's
	 * document is opened as on its doc page (its first tab's), with the composer's Refine mode for this prototype.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/board/canvas-hold.ts";
	import { openBoardScreen, type BoardParts } from "#lib/board/screen.svelte.ts";
	import PrototypePage from "#lib/prototypes/PrototypePage.svelte";
	import { PrototypePageState } from "#lib/prototypes/prototype-page.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	// The board that holds the prototype is an internal detail now: the first one unless the link names another.
	const boardParam = $derived(page.url.searchParams.get("board") ?? "first");
	const blockId = $derived(page.params.block ?? "");

	// The board's first tab is its document. "first" (a board list not read yet when the link was made) is the first board.
	const board = $derived(boardParam === "first" ? session.sheets?.firstBoard : session.sheets?.boards.find((b) => b.id === boardParam));
	const missing = $derived(!!session.sheets?.loaded && !board);
	const boardKey = $derived(board?.id ?? null);
	/** The tab whose document to open; undefined until the list of boards says which. */
	const sheet = $derived.by((): string | null | undefined => {
		const list = session.sheets;
		if (!list?.loaded || !boardKey) return undefined;
		return list.tabsOf(boardKey)[0]?.id ?? null;
	});
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (sheetId === undefined) return;
		// The board's document as its doc page had it open: the page does not load the board again.
		const held = untrack(() => {
			if (session.sheetId !== sheetId) session.sheetId = sheetId;
			session.setView("canvas");
			return holdCanvas(session.canvasHost, viewer, () => new CanvasState(session.canvasHost));
		});
		canvas = held.state;
		return () => {
			held.release();
			canvas = null;
		};
	});

	let parts = $state.raw<BoardParts | null>(null);
	let proto = $state.raw<PrototypePageState | null>(null);
	$effect(() => {
		const state = canvas;
		const id = blockId;
		if (!state || !id) return;
		const made = untrack(() => {
			let pageState: PrototypePageState | null = null;
			const opened = openBoardScreen(session, state, {
				base,
				away: true,
				prototypeId: id,
				refine: { blockId: () => id, chip: () => pageState?.roundChip, send: (overall, attachments) => pageState?.refine(overall, attachments) ?? Promise.resolve(false) },
			});
			pageState = new PrototypePageState(opened.parts, session, id, {
				screen: () => page.url.searchParams.get("screen"),
				show: (screenId) => {
					const url = new URL(page.url.href);
					if (screenId) url.searchParams.set("screen", screenId);
					else url.searchParams.delete("screen");
					void goto(`${url.pathname}${url.search}`, { reset: false });
				},
			});
			// The prototype's own chat is the tab shown, named after it.
			opened.parts.chats.show({ kind: "block", id, chatId: null });
			return { opened, pageState };
		});
		parts = made.opened.parts;
		proto = made.pageState;
		return () => {
			made.opened.dispose();
			parts = null;
			proto = null;
		};
	});
</script>

<svelte:head><title>{proto?.block ? proto.title : "Prototype"}</title></svelte:head>

{#if missing}
	<div class="grid flex-1 place-items-center p-6 text-body text-fg-muted" data-prototype-state="missing">This prototype is not there, or you cannot open it.</div>
{:else if parts && proto}
	<PrototypePage {session} {parts} {proto} />
{:else}
	<div class="grid flex-1 place-items-center"><Spinner size={16} /></div>
{/if}
