/**
 * Making a prototype in the workspace's prototype library (its own document, never a canvas), the way the Prototypes
 * page does for every "Prototype" asked for away from a doc. `makeOnLibrary` makes it on a library canvas a page already
 * holds; `makeLibraryPrototype` opens that document in the background, makes it and lets the document go, so the page
 * on screen (the Feedback inbox) stays where it is.
 */
import { detachedCanvas, type CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { recordFeedbackLinks } from "#lib/feedback/made.ts";
import { when } from "#lib/state/when.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { PrototypeOrder } from "#lib/workspace/work-draft.svelte.ts";
import type { SplitItem } from "@yard/shared/ui";
import { holdCanvas, KEEP_MS } from "./canvas-hold.ts";
import type { DocWork } from "./start-from-selection.svelte.ts";

/**
 * A32: what a doc's Start work offers besides the plan. "Make a prototype" asks an agent for a `.yproto` from the doc
 * (`POST /v1/projects/{project}/docs/{doc}/start-work`, kind `prototype`): it is an item like any other work.
 */
export const DOC_START_ITEMS: SplitItem[] = [
	{ id: "plan", label: "Turn into a plan and items", icon: "list-checks", hint: "Claude writes a plan to approve, then makes the items" },
	{ id: "prototype", label: "Make a prototype", icon: "app-window", hint: "Claude makes a .yproto from this doc" },
];

/** The doc page's Start work menu, picked by id. */
export function startFromDoc(work: DocWork, id: string): Promise<unknown> {
	return work.start(id === "prototype" ? "prototype" : "plan");
}

export interface MadePrototype {
	id: string;
	title: string;
	/** Resolves once the library lists it (its document reaches the server a moment after it is made). */
	listed: Promise<void>;
}

/** The library is read from the server: read it again until the new prototype is in it. */
async function listed(session: WorkspaceSession, id: string): Promise<void> {
	for (let tries = 0; tries < 10; tries++) {
		await session.sheets?.loadLibrary();
		if (session.sheets?.library.prototypes.some((proto) => proto.id === id)) return;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
}

/** Makes the prototype on `state`, the library's canvas, and tells the feedback entries it was asked for from. */
export async function makeOnLibrary(session: WorkspaceSession, state: CanvasState, order: PrototypeOrder): Promise<MadePrototype | null> {
	const sheetId = session.sheetId;
	const made = await state.prototypes.request(order.what, order.links, order.prefs ? { prefs: order.prefs } : undefined);
	if (!made) return null;
	const done = listed(session, made.id);
	const entryIds = order.feedbackEntryIds ?? [];
	if (entryIds.length && !(await recordFeedbackLinks(entryIds, { kind: "prototype", id: made.id, sheetId, title: made.title }))) session.toast(`The prototype was made, but the feedback ${entryIds.length > 1 ? "entries" : "entry"} could not be told about it.`, "error");
	return { id: made.id, title: made.title, listed: done };
}

/**
 * Makes the prototype without leaving the page on screen: the library's document is opened in the background (or the
 * one a page of the library still holds is taken over), the prototype made on it, and the document let go once the
 * library lists the prototype. Null when it could not be made; the reason has been said in a toast.
 */
export async function makeLibraryPrototype(session: WorkspaceSession, order: PrototypeOrder): Promise<MadePrototype | null> {
	if (!(await when(() => session.sheets?.loaded || null, 15_000))) {
		session.toast("The prototype could not be made: the workspace's documents did not load.", "error");
		return null;
	}
	const before = session.sheetId;
	const view = session.view;
	// The library is the workspace's own document (no tab), as on the Prototypes page.
	if (before !== null) session.sheetId = null;
	const viewer = session.workspace?.role === "viewer" || session.sheetReadOnly;
	const held = holdCanvas(session.canvasHost, viewer, () => detachedCanvas(session.canvasHost));
	try {
		const state = await when(() => (held.state.sync === "synced" && (order.links.length === 0 || held.state.blocks.length > 0) ? held.state : null), 15_000);
		if (!state) {
			session.toast("The prototype could not be made: the prototype library did not open.", "error");
			return null;
		}
		const made = await makeOnLibrary(session, state, order);
		if (!made) session.toast("The prototype could not be made.", "error");
		else await made.listed;
		return made;
	} finally {
		held.release();
		// The tab the page had comes back once the document is let go.
		if (before !== null)
			setTimeout(() => {
				if (session.sheetId !== null || session.view !== view) return;
				session.sheetId = before;
			}, KEEP_MS + 100);
	}
}
