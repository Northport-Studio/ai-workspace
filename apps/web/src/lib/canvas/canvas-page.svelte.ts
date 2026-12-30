/**
 * The Canvas app (A53) and an item's Canvas tab (A51): a project's canvases opened outside the old workspace frame.
 * The page has no workspace layout around it, so this makes the project's `WorkspaceSession` itself (the workspace of
 * a project has the project's slug), says which document is shown (the project's main canvas, one of its canvases by
 * id, or an item's canvas, by the item's container) and holds its `CanvasState` for `WorkspaceCanvas`.
 *
 * Call `canvasPage(() => input)` while the route's page starts: its effects run as long as the page is there.
 */
import { untrack } from "svelte";
import type { CanvasState } from "./canvas.svelte.ts";
import { detachedCanvas } from "./canvas.svelte.ts";
import type { CanvasHost } from "./host.ts";
import { holdCanvas } from "#lib/library/canvas-hold.ts";
import { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** What is shown: a canvas of the project (null: its main one), or the canvas of an item's container. */
export type CanvasTarget = { sheet: string | null } | { container: string };

export interface CanvasPageInput {
	org: string | null;
	/** The project's slug. */
	project: string | null;
	user: { id: string; name: string; email: string } | null;
	target: CanvasTarget;
}

/** One of the project's canvases, as the list and the switcher show it. */
export interface CanvasEntry {
	/** Its id in addresses: `main` for the project's own. */
	key: string;
	name: string;
	/** May not edit it. */
	readOnly: boolean;
	by: string | null;
}

export const MAIN_CANVAS = "main";

/** The project's canvases: the main one first, then each sheet of kind `canvas`. */
export function canvasEntries(sheets: readonly { id: string | null; name: string; kind: string; role: string; createdBy: { name: string } | null }[]): CanvasEntry[] {
	const main: CanvasEntry = { key: MAIN_CANVAS, name: "Main canvas", readOnly: false, by: null };
	const rest = sheets.filter((s) => s.id !== null && s.kind === "canvas").map((s) => ({ key: s.id!, name: s.name, readOnly: s.role === "viewer", by: s.createdBy?.name ?? null }));
	return [main, ...rest];
}

export function canvasPage(input: () => CanvasPageInput) {
	let session = $state.raw<WorkspaceSession | null>(null);
	let canvas = $state.raw<CanvasState | null>(null);
	// The target whose document could not be found (a canvas id that is not there, an item without a container's canvas).
	let missing = $state(false);

	const org = $derived(input().org);
	const project = $derived(input().project);
	const user = $derived(input().user);
	const target = $derived(input().target);

	// One session per project.
	$effect(() => {
		const o = org;
		const p = project;
		const u = user;
		if (!o || !p || !u) return;
		const next = untrack(() => new WorkspaceSession(o, p, u));
		session = next;
		void next.init();
		return () => {
			next.dispose();
			if (session === next) session = null;
		};
	});

	const ready = $derived(session?.workspace?.status === "ready");
	const sheets = $derived(session?.sheets ?? null);
	const containerKey = $derived("container" in target ? target.container : null);
	const sheetKey = $derived("sheet" in target ? target.sheet : null);

	$effect(() => {
		if (ready && containerKey) void untrack(() => session?.containerState?.load());
	});

	// Which document: a sheet the list knows (or the main one), or the container's.
	const host = $derived.by<CanvasHost | null>(() => {
		const s = session;
		if (!s || !ready) return null;
		if (containerKey) {
			const container = s.containerState?.byId(containerKey) ?? s.containerState?.bySlug(containerKey);
			return container ? s.containerHost(container.slug) : null;
		}
		if (sheetKey && !sheets?.loaded) return null;
		return s.canvasHost;
	});

	$effect(() => {
		const s = session;
		if (!s || !ready) return;
		const id = sheetKey;
		if (containerKey) {
			missing = !!s.containerState?.loaded && !host;
			return;
		}
		if (id && sheets?.loaded && !sheets.byId(id)) {
			missing = true;
			return;
		}
		missing = false;
		untrack(() => {
			if (s.sheetId !== id) s.sheetId = id;
		});
	});

	// One canvas per document, opened again when the person's right to edit changes.
	$effect(() => {
		const s = session;
		const h = host;
		if (!s || !h || missing) return;
		void s.sheetId;
		const viewer = s.workspace?.role === "viewer" || (!containerKey && s.sheetReadOnly);
		const held = untrack(() => holdCanvas(h, viewer, () => detachedCanvas(h)));
		const state = held.state;
		// A52: blocks open the project's objects (prototype pages, Files paths, automations) rather than the old views.
		const base = org && project ? `/${org}/${project}` : null;
		untrack(() => (state.objectsBase = base));
		canvas = state;
		const release = untrack(() => {
			if (!containerKey) s.setView("canvas");
			return s.bindCanvas({
				select: (ids) => state.select(ids),
				titleOf: (block) => state.titleOf(block),
				block: (id) => state.byId.get(id),
				blocks: () => state.blocks,
				addNote: () => void state.addNote(),
				addStat: (at) => state.stats.ask(at),
			});
		});
		return () => {
			release();
			held.release();
			if (state.objectsBase === base) state.objectsBase = null;
			if (canvas === state) canvas = null;
		};
	});

	return {
		get session() {
			return session;
		},
		get canvas() {
			return canvas;
		},
		get missing() {
			return missing;
		},
		get loading() {
			return !!session && (session.loading || (!ready && !session.error && !session.notFound));
		},
		get error() {
			if (session?.notFound) return "This project has no canvas you can open.";
			return session?.error ?? null;
		},
		/** The runner is not ready: the canvas cannot be opened live. */
		get waiting() {
			return !!session?.workspace && !ready;
		},
		get entries(): CanvasEntry[] {
			return canvasEntries(sheets?.items ?? []);
		},
		get sheetsLoaded() {
			return !!sheets?.loaded;
		},
		get readOnly() {
			return !session?.canEdit;
		},
	};
}

export type CanvasPage = ReturnType<typeof canvasPage>;
