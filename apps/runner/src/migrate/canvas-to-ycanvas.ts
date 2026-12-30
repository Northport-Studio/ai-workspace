/**
 * Canvases to live canvas bundles (plan A75, next to `layout-v2.ts` and `docs-to-ydoc.ts`).
 *
 * A canvas used to be the `blocks` / `edges` / `settings` maps (and `note:<id>` fragments) of a sheet's document
 * (`sheet:<ws>:<id>`), of the workspace's own (`ws:<id>`) or of a project's (`ctr:<ws>:<slug>`). Each becomes an
 * extra canvas bundle with a live document of its own (`ycanvas:<ws>:<bundle>`, kept by `doc/live-store.ts`):
 * `.yard/canvas/<slug>.ycanvas` for a sheet's or the workspace's, `.yard/items/<KEY-n>.item/canvas.ycanvas` for a
 * project that is an item.
 *
 * Everything is copied as it is stored: block ids, positions and sizes, groups (a block's `parent`), owners, links,
 * connectors and the notes' rich text. Nothing is deleted: the source documents keep their copy, so a rollback or an
 * older client loses nothing. Run again, a bundle that has a live document already is kept as it is; `dryRun` only
 * says what would be done; `rollback` copies what changed in the live documents back into their sources (blocks and
 * connectors set again, notes changed node by node; nothing removed from the source) and keeps the live state for a
 * second try.
 */
import { blocksMap, edgesMap, noteFragmentName, settingsMap } from "@yard/shared/canvas";
import { applyNodeToFragment, copyFragment, fragmentToNode, isLiveCanvasBundle } from "@yard/shared/doc";
import * as Y from "yjs";

/** Settings only a board (the docs' library) has: not part of a canvas. */
const BOARD_SETTINGS = new Set(["docsVersion", "docsRolledBack", "filingRules"]);

export interface CanvasSource {
	/** The collaborative document id: `sheet:<ws>:<id>`, `ws:<id>` or `ctr:<ws>:<slug>`. */
	docId: string;
	doc: Y.Doc;
	/** Where it goes: a live canvas bundle path (`canvasBundle`, `itemCanvasBundle`). */
	bundle: string;
}

/** The live canvases' documents, as `doc/live-store.ts` keeps them. */
export interface YcanvasTarget {
	/** Whether the bundle has a saved live document already. */
	has(bundle: string): boolean;
	/** The bundle's live document (an empty one when it has none yet). */
	doc(bundle: string): Y.Doc;
	/** Writes the bundle's document out (and makes the bundle's directory when it has none). */
	save(bundle: string): void;
}

export interface CanvasToYcanvasOptions {
	dryRun?: boolean;
	rollback?: boolean;
	origin?: unknown;
}

export interface CanvasMove {
	source: string;
	bundle: string;
	action: "copy" | "keep" | "restore" | "skip";
	blocks: number;
	edges: number;
}

export interface CanvasToYcanvasResult {
	canvases: CanvasMove[];
	dryRun: boolean;
}

/** A name safe as a bundle stem: lower case words joined by `-`. */
export function canvasSlug(name: string): string {
	const slug = name
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return slug && slug !== "main" ? slug : `canvas-${slug || "untitled"}`;
}

/** The bundle of a sheet's or the workspace's canvas. `main` is the workspace's file-backed canvas, never a target. */
export const canvasBundle = (slug: string): string => `.yard/canvas/${canvasSlug(slug)}.ycanvas`;

/** The canvas bundle of an item (a project that became an item, `KEY-n`). */
export const itemCanvasBundle = (key: string): string => `.yard/items/${key}.item/canvas.ycanvas`;

const isNoted = (value: unknown): value is { id: string } => !!value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string";
const clone = <T>(value: T): T => structuredClone(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The ids of the rich-text fragments a document holds: every `note:<id>` of a block, and a project's `spec`. */
function fragmentsOf(doc: Y.Doc): string[] {
	const names = new Set<string>();
	for (const [id, value] of blocksMap(doc).entries()) if (isNoted(value)) names.add(noteFragmentName(id));
	for (const name of doc.share.keys()) if (name.startsWith("note:") || name === "spec") names.add(name);
	return [...names];
}

function copyCanvas(from: Y.Doc, to: Y.Doc): void {
	const blocks = blocksMap(to);
	for (const [id, block] of blocksMap(from).entries()) blocks.set(id, clone(block));
	const edges = edgesMap(to);
	for (const [id, edge] of edgesMap(from).entries()) edges.set(id, clone(edge));
	const settings = settingsMap(to);
	for (const [key, value] of settingsMap(from).entries()) if (!BOARD_SETTINGS.has(key)) settings.set(key, clone(value));
	for (const name of fragmentsOf(from)) {
		const fragment = from.getXmlFragment(name);
		if (fragment.length) copyFragment(fragment, to.getXmlFragment(name));
	}
}

/** Copies back what differs; nothing in the source is removed. */
function restoreCanvas(live: Y.Doc, source: Y.Doc, origin: unknown): void {
	const blocks = blocksMap(source);
	for (const [id, block] of blocksMap(live).entries()) if (!same(blocks.get(id), block)) blocks.set(id, clone(block));
	const edges = edgesMap(source);
	for (const [id, edge] of edgesMap(live).entries()) if (!same(edges.get(id), edge)) edges.set(id, clone(edge));
	const settings = settingsMap(source);
	for (const [key, value] of settingsMap(live).entries()) if (!BOARD_SETTINGS.has(key) && !same(settings.get(key), value)) settings.set(key, clone(value));
	for (const name of fragmentsOf(live)) {
		const fragment = live.getXmlFragment(name);
		if (fragment.length) applyNodeToFragment(source.getXmlFragment(name), fragmentToNode(fragment), origin);
	}
}

/** Moves each source canvas into its live bundle, or back (see the top of the file). */
export function migrateCanvasesToYcanvas(sources: readonly CanvasSource[], target: YcanvasTarget, options: CanvasToYcanvasOptions = {}): CanvasToYcanvasResult {
	const origin = options.origin ?? "migrate";
	const dryRun = !!options.dryRun;
	const canvases: CanvasMove[] = [];
	const seen = new Set<string>();
	for (const source of sources) {
		const counts = { blocks: blocksMap(source.doc).size, edges: edgesMap(source.doc).size };
		const move = (action: CanvasMove["action"]) => canvases.push({ source: source.docId, bundle: source.bundle, action, ...counts });
		// Two sources for one bundle, or a path that is no live canvas: left where it is, said so.
		if (!isLiveCanvasBundle(source.bundle) || seen.has(source.bundle)) {
			move("skip");
			continue;
		}
		seen.add(source.bundle);
		if (options.rollback) {
			if (!target.has(source.bundle)) continue;
			move("restore");
			if (!dryRun) source.doc.transact(() => restoreCanvas(target.doc(source.bundle), source.doc, origin), origin);
			continue;
		}
		if (target.has(source.bundle)) {
			move("keep");
			continue;
		}
		// An empty canvas makes no bundle.
		if (!counts.blocks && !counts.edges) {
			move("skip");
			continue;
		}
		move("copy");
		if (dryRun) continue;
		const live = target.doc(source.bundle);
		live.transact(() => copyCanvas(source.doc, live), origin);
		target.save(source.bundle);
	}
	return { canvases, dryRun };
}
