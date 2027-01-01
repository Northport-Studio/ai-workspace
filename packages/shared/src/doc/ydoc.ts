/**
 * Live documents of their own (plan A25, A26, A48): each doc (`.ydoc` bundle) and each extra canvas (`.ycanvas`
 * bundle) is one Yjs document with its own realtime channel, `doc:ydoc:<workspaceId>:<docId>` and
 * `doc:ycanvas:<workspaceId>:<bundle path>`, instead of a part of the workspace document `ws:<id>`.
 *
 * A doc's Yjs document keeps its page under the same name the workspace document used (`page:<docId>`), so an
 * editor binds the same way whichever document it was given, and the move (`docs-to-ydoc`) copies the page as is.
 * Its `meta` map mirrors the doc's title from the workspace's docs list (still the list of docs), and `agents`
 * holds the agents editing it now (A30).
 */
import * as Y from "yjs";
import { DocId, docIds, pageFragmentName, parseDocId } from "../canvas/model.ts";
import { readSettings } from "../canvas/ops.ts";
import { parseBundlePath } from "../objects/bundle.ts";

/** `settings.docsVersion` once the docs' pages live in their own Yjs documents (the `docs-to-ydoc` migrator). */
export const DOCS_YDOC_VERSION = 2;

/** Whether a workspace document's docs have moved to their own Yjs documents. */
export const docsInYdoc = (workspaceDoc: Y.Doc): boolean => (readSettings(workspaceDoc).docsVersion ?? 0) >= DOCS_YDOC_VERSION;

export type LiveDocKind = "ydoc" | "ycanvas";

export interface ParsedLiveDocId {
	kind: LiveDocKind;
	workspaceId: string;
	/** The doc id (`doc_…`) of a `.ydoc`, the bundle path (`.yard/canvas/sketch.ycanvas`) of a `.ycanvas`. */
	id: string;
}

const WORKSPACE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Collaborative document ids of live docs and canvases, also the suffix of their `doc:` channel. */
export const liveDocIds = {
	doc: (workspaceId: string, docId: string) => `ydoc:${workspaceId}:${docId}`,
	canvas: (workspaceId: string, bundle: string) => `ycanvas:${workspaceId}:${bundle}`,
};

/** A `.ycanvas` bundle a channel may name: any but the home's main canvas, which is the workspace document. */
export const isLiveCanvasBundle = (bundle: string): boolean => parseBundlePath(bundle)?.kind === "canvas" && bundle !== ".yard/canvas/main.ycanvas" && !bundle.split("/").some((p) => p === "." || p === "..");

export function parseLiveDocId(docId: string): ParsedLiveDocId | null {
	const first = docId.indexOf(":");
	const second = docId.indexOf(":", first + 1);
	if (first < 0 || second < 0) return null;
	const kind = docId.slice(0, first);
	const workspaceId = docId.slice(first + 1, second);
	const id = docId.slice(second + 1);
	if (!WORKSPACE_ID.test(workspaceId)) return null;
	if (kind === "ydoc" && DocId.safeParse(id).success) return { kind, workspaceId, id };
	if (kind === "ycanvas" && isLiveCanvasBundle(id)) return { kind, workspaceId, id };
	return null;
}

/** A live doc's page: the fragment its editor binds. */
export const ydocPage = (doc: Y.Doc, docId: string): Y.XmlFragment => doc.getXmlFragment(pageFragmentName(docId));
/** A live doc's `title` (and `id`), mirrored from the workspace's docs list. */
export const ydocMeta = (doc: Y.Doc): Y.Map<string> => doc.getMap<string>("meta");

/**
 * Copies a fragment's content into an empty one, node by node (attributes and formatting kept), for moving a page
 * between documents without going through Markdown.
 */
export function copyFragment(from: Y.XmlFragment, to: Y.XmlFragment): void {
	const nodes = from.toArray().map((node) => (node as Y.XmlElement | Y.XmlText).clone());
	if (to.length) to.delete(0, to.length);
	if (nodes.length) to.insert(0, nodes as (Y.XmlElement | Y.XmlText)[]);
}

/** What the runner is asked about for any collaborative document id: a canvas (`ws:`, `sheet:`, `ctr:`) or a live one. */
export interface AnyDocRef {
	workspaceId: string;
	container: string | null;
	sheet: string | null;
	live?: { kind: LiveDocKind; id: string };
}

export function parseAnyDocId(docId: string): AnyDocRef | null {
	const canvas = parseDocId(docId);
	if (canvas) return canvas;
	const live = parseLiveDocId(docId);
	return live ? { workspaceId: live.workspaceId, container: null, sheet: null, live: { kind: live.kind, id: live.id } } : null;
}

/** The collaborative document id of a ref, live or not. */
export function docIdOf(ref: { workspaceId: string; container: string | null; sheet?: string | null; live?: { kind: LiveDocKind; id: string } }): string {
	if (ref.live) return ref.live.kind === "ydoc" ? liveDocIds.doc(ref.workspaceId, ref.live.id) : liveDocIds.canvas(ref.workspaceId, ref.live.id);
	return ref.container ? docIds.container(ref.workspaceId, ref.container) : docIds.sheet(ref.workspaceId, ref.sheet ?? null);
}
