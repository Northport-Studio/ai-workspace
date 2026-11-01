/**
 * A library's pages (its doc page, its Uploads, a prototype) all open the library's one document and hang the same parts
 * on it: the library, the doc page's answers to the editor, the chats column, and the place the work composer starts from. Made here once, and
 * registered as the open library so the sidebar shows its docs and files.
 */
import { untrack } from "svelte";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { LibraryState } from "./library.svelte.ts";
import { DocChatsState } from "./doc-chats.svelte.ts";
import { DocPageState } from "./doc-page.svelte.ts";
import type { LibraryScreen } from "./nav-props.svelte.ts";
import { libraryPlace, type RefinePlace } from "./work-place.ts";

export interface LibraryParts {
	library: LibraryState;
	page: DocPageState;
	chats: DocChatsState;
}

/** The address of the doc page (`/docs/<doc>`), with `?sheet=` of the document that keeps the doc when it is not the workspace's own. On another page of the library (`path`), the doc stays a query. */
export function libraryHref(base: string, sheetId: string | null, params: Record<string, string | null> = {}, path = ""): string {
	const { doc, ...rest } = params;
	const url = new URL(`${base}${path || (doc ? `/docs/${encodeURIComponent(doc)}` : "")}`, "http://x");
	if (sheetId) url.searchParams.set("sheet", sheetId);
	if (path && doc) url.searchParams.set("doc", doc);
	for (const [key, value] of Object.entries(rest)) if (value !== null) url.searchParams.set(key, value);
	return `${url.pathname}${url.search}`;
}

export function openLibraryScreen(
	session: WorkspaceSession,
	canvas: CanvasState,
	opts: {
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** The page's own address with these params (the doc page keeps its place; other pages go to it). */
		href?: (params: Record<string, string | null>) => string;
		onUploads?: boolean;
		/** Not the library's doc page: a doc opened from the side nav goes there. */
		away?: boolean;
		/** On a prototype's page: the prototype the side nav shows as open. */
		prototypeId?: string;
		/** On a prototype's page: Refine is a mode of the work composer while its round is open. */
		refine?: RefinePlace;
	},
): { parts: LibraryParts; dispose: () => void } {
	// The document on screen keeps the docs when it is a document of docs (the workspace's own, or one kept apart).
	const homeId = () => (session.sheets?.byId(session.sheetId)?.kind === "tab" ? session.sheetId : null);
	const home = (path: string) => {
		const id = homeId();
		return `${opts.base}${path}${id ? `?sheet=${encodeURIComponent(id)}` : ""}`;
	};
	const library = new LibraryState(canvas, {
		workspaceId: session.workspace!.id,
		userId: session.user.id,
		homeId,
		homeName: () => (homeId() ? (session.sheets?.byId(homeId())?.name ?? "Docs") : "Docs"),
		fileUrl: (path) => session.fileUrl(path),
		toast: (text, tone, action) => session.toast(text, tone, action),
		restoredPrototype: () => void session.sheets?.loadLibrary(),
		href: opts.href ?? ((params) => libraryHref(opts.base, session.sheetId, params)),
	});
	const chats = new DocChatsState(session, library);
	const page = new DocPageState(library, session);
	const parts: LibraryParts = { library, page, chats };
	// The work composer starts from this page while it is on screen: its doc, its chat column, its canvas. The
	// workspace's draft may be made after the page opened (the workspace was not ready yet): the page lends itself then.
	const place = libraryPlace(session, library, chats, opts.refine ?? null);
	const release = $effect.root(() => {
		$effect(() => {
			const work = session.work;
			if (work) return untrack(() => work.usePlace(place));
		});
		// Leaving a doc for another: the picks made in it and not sent yet go to the chats that asked.
		$effect(() => {
			const docId = library.docId;
			if (docId) return () => void page.sendAnswers(docId);
		});
	});
	const screen: LibraryScreen = {
		library,
		chats,
		get uploadsHref() {
			return home("/uploads");
		},
		onUploads: !!opts.onUploads,
		away: !!opts.away || !!opts.onUploads,
		prototypeId: opts.prototypeId,
		prototypeHref: (blockId) => home(`/prototypes/${encodeURIComponent(blockId)}`),
	};
	session.library = screen;
	return {
		parts,
		dispose: () => {
			if (session.library === screen) {
				session.library = null;
				// What was added or renamed on the page is what the sidebar lists from here on.
				void session.sheets?.loadLibrary();
			}
			release();
			chats.dispose();
			page.dispose();
			library.dispose();
		},
	};
}
