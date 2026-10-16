/**
 * A board's pages (its doc page, its Uploads, a prototype) all open the board's one document and hang the same parts
 * on it: the board, the doc page's answers to the editor, the chats column, and the place the work composer starts from. Made here once, and
 * registered as the open board so the sidebar shows its docs and files.
 */
import { untrack } from "svelte";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { BoardState } from "./board.svelte.ts";
import { DocChatsState } from "./doc-chats.svelte.ts";
import { DocPageState } from "./doc-page.svelte.ts";
import type { BoardScreen } from "./nav-props.svelte.ts";
import { boardPlace, type RefinePlace } from "./work-place.ts";

export interface BoardParts {
	board: BoardState;
	page: DocPageState;
	chats: DocChatsState;
}

/** The address of a board's page: its doc page (`?doc=`), with `?sheet=` of its first tab when it is not the first board. */
export function boardHref(base: string, sheetId: string | null, params: Record<string, string | null> = {}, path = ""): string {
	const url = new URL(`${base}${path}`, "http://x");
	if (sheetId) url.searchParams.set("sheet", sheetId);
	for (const [key, value] of Object.entries(params)) if (value !== null) url.searchParams.set(key, value);
	return `${url.pathname}${url.search}`;
}

export function openBoardScreen(
	session: WorkspaceSession,
	canvas: CanvasState,
	opts: {
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** The page's own address with these params (the doc page keeps its place; other pages go to it). */
		href?: (params: Record<string, string | null>) => string;
		onUploads?: boolean;
		/** Not the board's doc page: a doc opened from the side nav goes there. */
		away?: boolean;
		/** On a prototype's page: the prototype the side nav shows as open. */
		prototypeId?: string;
		/** On a prototype's page: Refine is a mode of the work composer while its round is open. */
		refine?: RefinePlace;
	},
): { parts: BoardParts; dispose: () => void } {
	const boardOf = () => session.sheets?.boardOf(session.sheetId);
	const boardId = () => boardOf()?.id ?? session.sheets?.firstBoard?.id ?? "first";
	const board = new BoardState(canvas, {
		workspaceId: session.workspace!.id,
		userId: session.user.id,
		boardId,
		boardName: () => boardOf()?.name ?? "Board",
		fileUrl: (path) => session.fileUrl(path),
		toast: (text, tone) => session.toast(text, tone),
		href: opts.href ?? ((params) => boardHref(opts.base, session.sheetId, params)),
	});
	const chats = new DocChatsState(session, board);
	const page = new DocPageState(board, session);
	const parts: BoardParts = { board, page, chats };
	// The work composer starts from this page while it is on screen: its doc, its chat column, its canvas. The
	// workspace's draft may be made after the page opened (the workspace was not ready yet): the page lends itself then.
	const place = boardPlace(session, board, chats, opts.refine ?? null);
	const release = $effect.root(() => {
		$effect(() => {
			const work = session.work;
			if (work) return untrack(() => work.usePlace(place));
		});
	});
	const screen: BoardScreen = {
		board,
		chats,
		get uploadsHref() {
			const id = boardId();
			return `${opts.base}/uploads${id === "first" ? "" : `?board=${encodeURIComponent(id)}`}`;
		},
		onUploads: !!opts.onUploads,
		away: !!opts.away || !!opts.onUploads,
		prototypeId: opts.prototypeId,
		prototypeHref: (blockId) => `${opts.base}/prototypes/${encodeURIComponent(blockId)}${boardId() === "first" ? "" : `?board=${encodeURIComponent(boardId())}`}`,
	};
	session.board = screen;
	return {
		parts,
		dispose: () => {
			if (session.board === screen) session.board = null;
			release();
			chats.dispose();
			page.dispose();
			board.dispose();
		},
	};
}
