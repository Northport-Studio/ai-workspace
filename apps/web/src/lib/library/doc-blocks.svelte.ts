/**
 * What a block of a project's canvas looks like where a doc of the Docs app embeds it (`[[block:<id>]]`, an embed kept
 * from the library's docs): read from the project's workspace document (`ws:<project>`, where the canvas keeps its
 * blocks and their notes), opened only once a doc asks for a block and left when the page goes. A block shows as what
 * it is (a note's first lines, a link's site and description, a picture, a file's size, a code excerpt's lines), never
 * as a bare "Block".
 */
import { formatBytes } from "@yard/shared";
import { type Block, blockTitle, docIds, getBlock, isKept, noteFragmentName, prototypeFacts, shownScreens } from "@yard/shared/canvas";
import { docText, fragmentToNode } from "@yard/shared/doc";
import type { ReferenceKind } from "@yard/shared/ui";
import { DocProvider } from "@yard/shared/realtime";
import * as Y from "yjs";
import { hub } from "#lib/realtime/hub.ts";
import type { ReferenceShown } from "#lib/editor/reference-shown.ts";

const LABEL: Partial<Record<Block["type"], string>> = { note: "Note", image: "Image", file: "File", link: "Link", code: "Code", repo: "Repository", container: "Project", prototype: "Prototype", spec: "Spec", tree: "Tree", stat: "Stat", report: "Report", context: "Group" };
const KIND: Partial<Record<Block["type"], ReferenceKind>> = { note: "note", image: "image", file: "file", link: "link", code: "code", repo: "repo", container: "project", prototype: "prototype", spec: "doc", context: "context", report: "doc" };

const extOf = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase().slice(0, 6) : "");
const site = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** What the reader of a block needs from the page: a note's text as lines, and where a file of the project is served. */
export interface BlockLookup {
	lines(blockId: string): string[];
	fileUrl(path: string): string | undefined;
}

/** A block as an embed shows it: what it is in a word, its title, one line of facts and a few lines of it. Pure. */
export function blockShown(block: Block, look: BlockLookup): ReferenceShown {
	const kind = KIND[block.type] ?? "block";
	const label = LABEL[block.type] ?? "Block";
	const title = blockTitle(block);
	switch (block.type) {
		case "note":
		case "spec": {
			const lines = look.lines(block.id);
			const first = lines[0]?.trim();
			return { kind, label, title: first || title, ...(lines.length > 1 ? { text: lines.slice(1).join("\n").slice(0, 280) } : {}) };
		}
		case "image":
			return { kind, label, title: block.title || title, meta: block.file, src: look.fileUrl(block.file) };
		case "file": {
			const ext = extOf(block.title || block.file);
			return { kind, label: ext || label, title: block.title || title, meta: [ext, formatBytes(block.size)].filter(Boolean).join(" · ") || block.file };
		}
		case "link":
			return { kind, label, title: block.title || site(block.url), meta: block.site ?? site(block.url), ...(block.description ? { text: block.description } : {}), ...(block.image ? { thumb: block.image } : {}) };
		case "code": {
			const lines = block.from ? `lines ${block.from}${block.to && block.to !== block.from ? `–${block.to}` : ""}` : "";
			return { kind, label, title, meta: [block.path, lines, block.repo].filter(Boolean).join(" · ") };
		}
		case "repo":
			return { kind, label, title: block.title, meta: `Branch ${block.branch}`, ...(block.highlights.length ? { text: block.highlights.map((h) => h.path + (h.note ? `: ${h.note}` : "")).join("\n") } : {}) };
		case "prototype": {
			const first = shownScreens(block)[0];
			const left = block.screens.filter((screen) => !isKept(screen)).length;
			return { kind, label, title, meta: prototypeFacts(block), ...(first ? { thumb: look.fileUrl(first.image) } : {}), ...(left ? { status: `${left} not kept` } : {}) };
		}
		default:
			return { kind, label, title };
	}
}

/** Where pressing a block's embed goes: a link's page, a file or picture as the project serves it, else the canvas it is on. */
export function blockTarget(block: Block, look: Pick<BlockLookup, "fileUrl">, canvasHref: string): { href: string; external: boolean } {
	if (block.type === "link") return { href: block.url, external: true };
	if (block.type === "image" || block.type === "file") {
		const url = look.fileUrl(block.file);
		if (url) return { href: url, external: true };
	}
	return { href: canvasHref, external: false };
}

/**
 * The blocks of one project's canvas, for the embeds of the doc on screen. `shown` and `target` are read while drawing:
 * the first one asked opens the document; every change to it (a block renamed, a note typed in) draws the embeds again.
 */
export class ProjectBlocks {
	readonly #project: () => string | null;
	readonly #fileUrl: (path: string) => string | undefined;
	#open: { project: string; doc: Y.Doc; provider: DocProvider; off: () => void } | null = null;
	/** Bumped on every change to the document: what the embeds read. */
	#revision = $state(0);
	#synced = $state(false);

	constructor(opts: { project: () => string | null; fileUrl: (path: string) => string | undefined }) {
		this.#project = opts.project;
		this.#fileUrl = opts.fileUrl;
	}

	#doc(): Y.Doc | null {
		const project = this.#project();
		if (!project) return null;
		if (this.#open?.project === project) return this.#open.doc;
		this.dispose();
		hub.start();
		const doc = new Y.Doc();
		const provider = new DocProvider(hub, docIds.workspace(project), doc);
		const changed = () => queueMicrotask(() => this.#revision++);
		doc.on("update", changed);
		this.#open = { project, doc, provider, off: () => doc.off("update", changed) };
		void provider.whenSynced().then(() => {
			if (this.#open?.doc === doc) queueMicrotask(() => (this.#synced = true));
		});
		return doc;
	}

	#look(doc: Y.Doc): BlockLookup {
		return {
			lines: (id) => {
				try {
					return docText(fragmentToNode(doc.getXmlFragment(noteFragmentName(id)))).slice(0, 6);
				} catch {
					// A note not synced yet has no text.
					return [];
				}
			},
			fileUrl: this.#fileUrl,
		};
	}

	/** The block as the embed shows it; while the canvas is read, its own label; a block gone from the canvas, as missing. */
	shown(blockId: string, label: string): ReferenceShown {
		const doc = this.#doc();
		void this.#revision;
		const block = doc ? getBlock(doc, blockId) : null;
		if (block) return blockShown(block, this.#look(doc!));
		if (!doc || !this.#synced) return { kind: "block", title: label || "Block", label: "Block" };
		return { kind: "block", title: label || "Block", label: "Block", meta: "Not on this project's canvas any more", missing: true };
	}

	/** Where pressing it goes, or null while it is not known. */
	target(blockId: string, canvasHref: string): { href: string; external: boolean } | null {
		const doc = this.#doc();
		const block = doc ? getBlock(doc, blockId) : null;
		return block ? blockTarget(block, { fileUrl: this.#fileUrl }, canvasHref) : null;
	}

	dispose(): void {
		const open = this.#open;
		if (!open) return;
		this.#open = null;
		open.off();
		open.provider.destroy();
		open.doc.destroy();
		this.#synced = false;
	}
}
