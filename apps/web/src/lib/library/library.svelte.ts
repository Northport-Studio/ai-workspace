/**
 * The workspace's docs on screen: its docs, the doc that is open, its library grouped by kind for the side nav, what is
 * ticked for the composer and the file opened in the main pane. Built on the canvas state (`CanvasState`) of the
 * document that keeps them (the workspace's own, or one kept apart), which keeps it in sync and uploads
 * files; this adds the docs and the filing the canvas had no use for (`@yard/shared/canvas` docs.ts).
 */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import * as Y from "yjs";
import {
	addDoc,
	archiveDoc,
	setDocAgentEdits,
	autoNameDoc,
	type Block,
	blocksScope,
	blockTitle,
	DEFAULT_FILING_RULES,
	deleteBlocks,
	deleteDoc,
	type DocMeta,
	docsMap,
	docsScope,
	fileBlocks,
	filesByKind,
	type FileGroup,
	type FileGroupId,
	pageBlockIds,
	pageReferenceIds,
	pageFragment,
	type PlaceAt,
	placeInDoc,
	readDocs,
	readSettings,
	renameDoc,
	reorderDocs,
	settingsMap,
	suggestDocNames,
} from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { IconName, ProjectContextChip } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { Picked } from "./picked.svelte.ts";

export interface LibraryHost {
	workspaceId: string;
	userId: string;
	/**
	 * The document that keeps these docs: null for the workspace's own, else a document of docs kept apart from it (a
	 * sheet of kind `tab` kept apart). Its name, as the pages say it.
	 */
	homeId: () => string | null;
	homeName: () => string;
	fileUrl: (path: string) => string;
	toast: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;
	/** A deleted prototype came back from the toast's Undo: the lists that forgot it hear of it again. */
	restoredPrototype?: () => void;
	/** The address of the doc page with these search params. */
	href: (params: Record<string, string | null>) => string;
}

/** This browser shows the workspace's document as its old canvas (`?canvas=1`): see the workspace's page. */
export const LIBRARY_CANVAS_KEY = "yard:library-canvas";

const storage = {
	get(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set(key: string, value: string): void {
		try {
			localStorage.setItem(key, value);
		} catch {
			// Private windows and blocked storage: only this browser's convenience is lost.
		}
	},
};

/** How a block shows in a list: its icon, by kind. */
export function blockIcon(block: Block): IconName {
	switch (block.type) {
		case "image":
			return "image";
		case "file":
			return "file";
		case "note":
			return "note";
		case "link":
			return "link";
		case "code":
			return "code";
		case "repo":
			return "repo";
		case "prototype":
			return "grid";
		case "spec":
			return "file-text";
		case "container":
			return "layers";
		case "tree":
			return "list";
		case "stat":
			return "table";
		case "goal":
			return "target";
		default:
			return "activity";
	}
}

/** What a context chip says after the name: a repository its branch, everything else its kind. */
const CONTEXT_KIND: Partial<Record<string, string>> = { note: "note", image: "upload", file: "upload", link: "link", code: "code", repo: "repository", prototype: "prototype", spec: "spec", container: "project", tree: "tree", stat: "stat", goal: "goal" };

/** A block as a chip of a Context row (a doc's, a sheet's): its name, its kind, its icon, opening it as a block of `sheetId`. */
export function blockContextChip(block: Block, title: string, sheetId: string | null, removable: boolean): ProjectContextChip {
	const label = title || "Untitled";
	return {
		id: block.id,
		ref: { kind: "block", id: block.id, label, blockType: block.type, scope: { sheetId } },
		label,
		icon: blockIcon(block),
		kind: (block.type === "repo" ? block.branch || CONTEXT_KIND.repo : CONTEXT_KIND[block.type]) ?? block.type,
		removable,
	};
}

export function formatBytes(bytes: number | undefined): string {
	if (!bytes || bytes < 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The doc's text, for its name suggestions: what is written, without the blocks placed in it. */
export function pageText(doc: Y.Doc, docId: string, max = 2000): string {
	return fragmentToMarkdown(pageFragment(doc, docId))
		.split("\n")
		.filter((line) => !/^\[\[block:/.test(line) && !/^```cards$|^```$/.test(line))
		.join("\n")
		.trim()
		.slice(0, max);
}

export class LibraryState {
	readonly picked = new Picked();
	docs = $state.raw<DocMeta[]>([]);
	/** The doc on screen; null for the library's overview (its docs and the workspace's projects). */
	docId = $state<string | null>(null);
	/** The doc whose deletion waits to be confirmed. */
	deleting = $state.raw<DocMeta | null>(null);
	/** The prototype a "Delete prototype?" is asked for, from wherever it was asked. */
	deletingPrototype = $state.raw<{ id: string; title: string } | null>(null);
	/** Bumped whenever a page changes: what reads pages (counts, placed in) reads it. */
	revision = $state(0);
	/** The file shown in the main pane over the page (a doc, Uploads, a prototype), by block id; `null` for the page itself. */
	shown = $state<string | null>(null);
	query = $state("");
	/** When this person last looked at Uploads, for "N new". */
	uploadsSeenAt = $state<string | undefined>(undefined);
	/** The library had no docs and is being moved from tabs to docs. */
	migrating = $state(false);
	/** Suggestions are being fetched for these docs. */
	readonly naming = new Set<string>();
	#stop: () => void;
	#asked = new Set<string>();

	constructor(
		readonly canvas: CanvasState,
		readonly host: LibraryHost,
	) {
		this.uploadsSeenAt = storage.get(this.#seenKey) ?? undefined;
		this.#stop = $effect.root(() => {
			// The docs and pages of the document on screen, read again whenever they change.
			$effect(() => {
				const doc = this.canvas.doc;
				return untrack(() => this.#observe(doc));
			});
			// Once the live document is in: a library without docs is moved to docs, once.
			$effect(() => {
				if (this.canvas.sync !== "synced" || this.canvas.showingSnapshot) return;
				untrack(() => void this.#ensureDocs());
			});
			// The doc on screen went (deleted here or by someone else): back to the overview.
			$effect(() => {
				const docs = this.docs;
				untrack(() => {
					if (this.docId && this.canvas.sync === "synced" && !docs.some((d) => d.id === this.docId)) this.docId = null;
				});
			});
			// What no longer exists is not ticked any more.
			$effect(() => {
				const docIds = new Set(this.docs.map((d) => d.id));
				const blockIds = new Set(this.canvas.blocks.map((b) => b.id));
				untrack(() => this.picked.prune(docIds, blockIds));
			});
			// An untitled doc with something written in it asks for names; one nobody named takes the first after 5 minutes.
			$effect(() => {
				void this.revision;
				const docs = this.docs;
				untrack(() => {
					for (const meta of docs) if (meta.naming === "untitled") this.#maybeSuggest(meta);
				});
			});
			$effect(() => {
				const waiting = this.docs.filter((d) => d.naming === "suggested" && d.autoNameAt);
				if (!waiting.length || this.canvas.readOnly) return;
				const next = Math.min(...waiting.map((d) => Date.parse(d.autoNameAt!)));
				const timer = setTimeout(() => untrack(() => this.#autoName()), Math.max(1000, next - Date.now() + 250));
				return () => clearTimeout(timer);
			});
		});
	}

	get #seenKey(): string {
		return `yard:library-uploads-seen:${this.host.userId}:${this.host.homeId() ?? "workspace"}`;
	}

	#observe(doc: Y.Doc): () => void {
		const docs = docsMap(doc);
		const read = () => (this.docs = readDocs(doc));
		read();
		docs.observe(read);
		// Pages are fragments of the same document: any change to text or embeds is a page change.
		const bump = (tr: Y.Transaction) => {
			for (const type of tr.changedParentTypes.keys()) {
				if (type instanceof Y.XmlFragment || type instanceof Y.XmlElement || type instanceof Y.XmlText) {
					this.revision++;
					return;
				}
			}
		};
		doc.on("afterTransaction", bump);
		return () => {
			docs.unobserve(read);
			doc.off("afterTransaction", bump);
		};
	}

	dispose(): void {
		this.#stop();
	}

	/** The docs listed with the library, without the archived ones. */
	get active(): DocMeta[] {
		return this.docs.filter((d) => !d.archived);
	}

	get archived(): DocMeta[] {
		return this.docs.filter((d) => d.archived);
	}

	get current(): DocMeta | null {
		return this.docs.find((d) => d.id === this.docId) ?? null;
	}

	get readOnly(): boolean {
		return this.canvas.readOnly;
	}

	get filingRules(): string {
		void this.revision;
		return readSettings(this.canvas.doc).filingRules ?? DEFAULT_FILING_RULES;
	}

	setFilingRules(rules: string): boolean {
		const text = rules.trim();
		return this.canvas.editLibrary((doc, origin) => doc.transact(() => settingsMap(doc).set("filingRules", text && text !== DEFAULT_FILING_RULES ? text.slice(0, 4000) : undefined), origin), "edit filing rules");
	}

	/** The workspace's document from before docs: its canvas becomes a doc on the runner, once (an empty one makes none). */
	async #ensureDocs(): Promise<void> {
		const doc = this.canvas.doc;
		if (readSettings(doc).docsVersion || readDocs(doc).length || this.migrating || this.canvas.readOnly || this.host.homeId() !== null) return;
		this.migrating = true;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/migrate-docs", { params: { path: { ws: this.host.workspaceId } } }));
		} catch (err) {
			// No migration to be had (an older runner): the workspace starts with no doc.
			if (!readDocs(this.canvas.doc).length && !this.canvas.readOnly) {
				this.canvas.editLibrary((d, origin) => void d.transact(() => settingsMap(d).set("docsVersion", 1), origin), "start docs");
				if (!(err instanceof Error && /404|not_found/.test(err.message))) console.warn("library docs:", errorText(err));
			}
		} finally {
			this.migrating = false;
		}
	}

	open(docId: string): void {
		if (!this.docs.some((d) => d.id === docId)) return;
		this.docId = docId;
		void goto(this.host.href({ doc: docId }));
	}

	/** The library's overview: its docs and the workspace's projects, no doc open. */
	overview(): void {
		this.docId = null;
		void goto(this.host.href({ doc: null }));
	}

	/** The doc migrated from a tab, for an old `?sheet=` link. */
	docOfSheet(sheetId: string): DocMeta | undefined {
		return this.docs.find((d) => d.sheet === sheetId);
	}

	addDoc(): DocMeta | null {
		let made: DocMeta | null = null;
		this.canvas.editLibrary((doc, origin, author) => (made = addDoc(doc, author, origin)), "add doc");
		if (made) this.open((made as DocMeta).id);
		return made;
	}

	rename(docId: string, title: string): void {
		this.canvas.editLibrary((doc, origin) => void renameDoc(doc, docId, title, origin), "rename doc");
	}

	/** Deletes a doc, the last one too; the overview takes the place of the doc that was open. The toast's Undo brings it back. */
	remove(docId: string): void {
		this.deleting = null;
		const title = this.docs.find((d) => d.id === docId)?.title || "Untitled";
		const undo = this.canvas.editLibraryUndoable((doc, origin) => deleteDoc(doc, docId, origin), "delete doc", (doc) => docsScope(doc, [docId]));
		if (!undo) return;
		if (this.docId === docId) this.overview();
		this.host.toast(`Deleted "${title}"`, "default", { label: "Undo", run: () => this.#takeBack(undo, title) });
	}

	/** Deletes a prototype's block from the library, for everyone. The toast's Undo brings it back. */
	removePrototype(blockId: string): void {
		const title = this.deletingPrototype?.title ?? "Prototype";
		this.deletingPrototype = null;
		const undo = this.canvas.editLibraryUndoable((doc, origin) => deleteBlocks(doc, [blockId], origin).length > 0, "delete", blocksScope);
		if (!undo) return;
		this.host.toast(`Deleted "${title}"`, "default", {
			label: "Undo",
			run: () => {
				if (this.#takeBack(undo, title)) this.host.restoredPrototype?.();
			},
		});
	}

	/** A toast's Undo after a delete: whether it came back. */
	#takeBack(undo: () => boolean, title: string): boolean {
		if (undo()) {
			this.host.toast(`Restored "${title}"`);
			return true;
		}
		if (!this.canvas.readOnly) this.host.toast(`"${title}" could not be restored: its canvas is no longer open here. The canvas's history has it.`, "error");
		return false;
	}

	/** How agents' edits to a doc land: ask first, apply directly when asked, or (null) as the workspace says. */
	setAgentEdits(docId: string, mode: "ask" | "direct" | null): void {
		if (!this.canvas.editLibrary((doc, origin) => void setDocAgentEdits(doc, docId, mode, origin), "doc agent edits")) return;
		this.host.toast(mode === "ask" ? "Agents ask before editing this doc" : mode === "direct" ? "Agents edit this doc directly when asked" : "This doc follows the workspace for agent edits");
	}

	/** Puts a doc away under "Archived", or brings it back to the library's docs. */
	archive(docId: string, archived = true): void {
		const meta = this.docs.find((d) => d.id === docId);
		if (!this.canvas.editLibrary((doc, origin) => void archiveDoc(doc, docId, archived, origin), archived ? "archive doc" : "restore doc")) return;
		if (archived && this.docId === docId) this.overview();
		this.host.toast(archived ? `Archived "${meta?.title || "Untitled"}"` : `Restored "${meta?.title || "Untitled"}"`);
	}

	reorder(ids: string[]): void {
		this.canvas.editLibrary((doc, origin) => reorderDocs(doc, ids, origin), "reorder docs");
	}

	/** Asks for names once something is written (a sentence or so). */
	#maybeSuggest(meta: DocMeta): void {
		if (this.#asked.has(meta.id) || this.canvas.readOnly) return;
		const text = pageText(this.canvas.doc, meta.id);
		if (text.replace(/\s+/g, " ").length < 60) return;
		this.#asked.add(meta.id);
		void this.suggest(meta.id, text);
	}

	/** Fetches three names for a doc from its text (the refresh button asks again). */
	async suggest(docId: string, text = pageText(this.canvas.doc, docId)): Promise<void> {
		if (!text.trim() || this.naming.has(docId)) return;
		this.naming.add(docId);
		try {
			const result = (await unwrap(
				(api.POST as unknown as (path: string, init: unknown) => Promise<unknown>)("/v1/workspaces/{ws}/docs/name-suggestions", { params: { path: { ws: this.host.workspaceId } }, body: { text } }) as never,
			)) as { suggestions: string[] };
			this.canvas.editLibrary((doc, origin) => void suggestDocNames(doc, docId, result.suggestions, Date.now(), origin), "suggest names");
		} catch {
			// Names from the first line of text, when the agent cannot be asked.
			const first = text.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
			const words = first.split(/\s+/).slice(0, 5).join(" ").replace(/[.,:;!?]+$/, "");
			if (words) this.canvas.editLibrary((doc, origin) => void suggestDocNames(doc, docId, [words], Date.now(), origin), "suggest names");
		} finally {
			this.naming.delete(docId);
		}
	}

	#autoName(): void {
		const now = Date.now();
		for (const meta of this.docs) if (meta.naming === "suggested" && meta.autoNameAt && Date.parse(meta.autoNameAt) <= now) this.canvas.editLibrary((doc, origin) => void autoNameDoc(doc, meta.id, now, origin), "name doc");
	}

	// ── The library ───────────────────────────────────────────────────────

	get groups(): FileGroup[] {
		return filesByKind(this.canvas.blocks, this.uploadsSeenAt);
	}

	get uploads(): FileGroup {
		return this.groups.find((g) => g.id === "uploads")!;
	}

	markUploadsSeen(): void {
		const now = new Date().toISOString();
		this.uploadsSeenAt = now;
		storage.set(this.#seenKey, now);
	}

	/** Blocks placed in a doc, in order. */
	placed(docId: string): string[] {
		void this.revision;
		return pageBlockIds(pageFragment(this.canvas.doc, docId));
	}

	/** Blocks a doc refers to, in order: what it places, then what its text mentions (a repository by its block). */
	referenced(docId: string): string[] {
		void this.revision;
		return pageReferenceIds(this.canvas.doc, docId);
	}

	/** The docs that place a block. */
	placedIn(blockId: string): DocMeta[] {
		void this.revision;
		return this.docs.filter((d) => pageBlockIds(pageFragment(this.canvas.doc, d.id)).includes(blockId));
	}

	titleOf(block: Block): string {
		return this.canvas.titleOf(block) || blockTitle(block);
	}

	/** What a file row says at its right. */
	metaOf(block: Block): string | undefined {
		if (block.type === "file") return formatBytes(block.size);
		if (block.type === "repo") return block.branch;
		if (block.type === "prototype") return block.round ? `round ${block.round}` : undefined;
		if (block.type === "code") return block.from ? `L${block.from}${block.to && block.to !== block.from ? `–${block.to}` : ""}` : undefined;
		return undefined;
	}

	// ── Opening a file in the main pane ───────────────────────────────────

	/** Shows a file in the main pane, over the page; the chats beside it do not change. */
	openFile(blockId: string): void {
		this.shown = blockId;
	}

	/** Back to the page under the file. */
	closeFile(): void {
		this.shown = null;
	}

	// ── Placing and filing ────────────────────────────────────────────────

	/** Places blocks in a doc (the open one by default). One block is an embed, several a Cards block. */
	place(blockIds: string[], at: PlaceAt = "end", docId = this.docId): boolean {
		if (!docId || !blockIds.length) return false;
		return this.canvas.editLibrary((doc, origin) => void placeInDoc(doc, docId, blockIds, at, origin), blockIds.length > 1 ? "place cards" : "place");
	}

	/** Moves blocks out of Uploads into a folder, or to their kind's group (null). */
	file(blockIds: string[], folder: string | null): boolean {
		return this.canvas.editLibrary((doc, origin) => void fileBlocks(doc, blockIds, folder, origin), "move");
	}

	/** Files dropped or pasted: uploaded into Uploads, and placed in the open doc when `place` says where. */
	addFiles(files: File[], via: "side" | "paste" | "composer" | "upload", place?: PlaceAt, then?: (ids: string[]) => void): void {
		if (!files.length) return;
		void this.canvas.addFiles(files, undefined, {
			cameFrom: { via, ...(this.docId ? { docId: this.docId } : {}) },
			onadded: (ids) => {
				if (place !== undefined) this.place(ids, place);
				then?.(ids);
			},
		});
	}
}
