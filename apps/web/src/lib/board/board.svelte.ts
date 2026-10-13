/**
 * A board on screen: its docs, the doc that is open, its library grouped by kind for the side nav, what is ticked
 * for the composer and the files opened beside the chats. Built on the board's canvas state (`CanvasState`), which
 * holds the board's one document (its first tab's), keeps it in sync and uploads files; the board adds the docs and
 * the filing the canvas had no use for (`@yard/shared/canvas` docs.ts).
 */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import * as Y from "yjs";
import {
	addDoc,
	archiveDoc,
	autoNameDoc,
	type Block,
	blockTitle,
	DEFAULT_FILING_RULES,
	deleteDoc,
	type DocMeta,
	docsMap,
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
import type { BoardNavDoc, BoardNavFile, BoardNavGroup, IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import { Picked } from "./picked.svelte.ts";

export interface BoardHost {
	workspaceId: string;
	userId: string;
	/** The board's id, and its name as the sidebar says it. */
	boardId: () => string;
	boardName: () => string;
	/** The tabs the board had before it had docs, for a link to one of them (`?sheet=`). */
	fileUrl: (path: string) => string;
	toast: (text: string, tone?: "default" | "error") => void;
	/** The address of this board with these search params. */
	href: (params: Record<string, string | null>) => string;
}

const ICON: Record<FileGroupId, IconName> = {
	uploads: "download",
	images: "image",
	files: "file",
	notes: "note",
	links: "link",
	code: "code",
	research: "folder",
	prototypes: "grid",
	repos: "repo",
	projects: "layers",
	specs: "file-text",
	monitors: "activity",
	stats: "table",
};

/** This browser shows boards as their old canvas (`?canvas=1`): see the board page. */
export const BOARD_CANVAS_KEY = "yard:board-canvas";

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
		default:
			return "activity";
	}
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

export class BoardState {
	readonly picked = new Picked();
	docs = $state.raw<DocMeta[]>([]);
	/** The doc on screen; null for the board's overview (its docs and the workspace's projects). */
	docId = $state<string | null>(null);
	/** The doc whose deletion waits to be confirmed. */
	deleting = $state.raw<DocMeta | null>(null);
	/** Bumped whenever a page changes: what reads pages (counts, placed in) reads it. */
	revision = $state(0);
	/** Files opened beside the chats, as tabs, by block id. */
	opened = $state.raw<string[]>([]);
	/** The tab shown in the right column: a chat (`null`) or an opened file. */
	shown = $state<string | null>(null);
	query = $state("");
	folded = $state.raw<ReadonlySet<string>>(new Set());
	/** Doc rows of the side nav unfolded to their chats. */
	expandedDocs = $state.raw<ReadonlySet<string>>(new Set());
	/** When this person last looked at Uploads, for "N new". */
	uploadsSeenAt = $state<string | undefined>(undefined);
	/** The board had no docs and is being moved from tabs to docs. */
	migrating = $state(false);
	/** Suggestions are being fetched for these docs. */
	readonly naming = new Set<string>();
	#stop: () => void;
	#asked = new Set<string>();

	constructor(
		readonly canvas: CanvasState,
		readonly host: BoardHost,
	) {
		const key = `yard:board-folds:${host.userId}:${host.boardId()}`;
		const saved = storage.get(key);
		this.folded = new Set(saved ? (JSON.parse(saved) as string[]) : ["files", "notes", "links", "code", "research", "projects", "specs", "monitors", "stats"]);
		this.#savedFolds = !!saved;
		this.uploadsSeenAt = storage.get(this.#seenKey) ?? undefined;
		this.#stop = $effect.root(() => {
			// The docs and pages of the document on screen, read again whenever they change.
			$effect(() => {
				const doc = this.canvas.doc;
				return untrack(() => this.#observe(doc));
			});
			// Once the live document is in: a board without docs is moved to docs, once.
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
			// The doc on screen is what the composer reads by default: it is ticked, and the tick follows to the next doc opened.
			$effect(() => {
				const id = this.docId;
				untrack(() => this.picked.follow(id));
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
		return `yard:board-uploads-seen:${this.host.userId}:${this.host.boardId()}`;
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

	/** The docs listed with the board, without the archived ones. */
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
		return this.canvas.editBoard((doc, origin) => doc.transact(() => settingsMap(doc).set("filingRules", text && text !== DEFAULT_FILING_RULES ? text.slice(0, 4000) : undefined), origin), "edit filing rules");
	}

	/** A board from before docs: its tabs become docs on the runner, once (an empty tab makes none). */
	async #ensureDocs(): Promise<void> {
		const doc = this.canvas.doc;
		if (readSettings(doc).docsVersion || readDocs(doc).length || this.migrating || this.canvas.readOnly) return;
		this.migrating = true;
		try {
			const made = await unwrap(
				(api.POST as unknown as (path: string, init: unknown) => Promise<{ data?: { made: number }; error?: unknown; response: Response }>)("/v1/workspaces/{ws}/boards/{board}/migrate-docs", {
					params: { path: { ws: this.host.workspaceId, board: this.host.boardId() } },
				}) as never,
			);
			void made;
		} catch (err) {
			// No migration to be had (an older runner, or no route yet): the board starts with no doc.
			if (!readDocs(this.canvas.doc).length && !this.canvas.readOnly) {
				this.canvas.editBoard((d, origin) => void d.transact(() => settingsMap(d).set("docsVersion", 1), origin), "start docs");
				if (!(err instanceof Error && /404|not_found/.test(err.message))) console.warn("board docs:", errorText(err));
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

	/** The board's overview: its docs and the workspace's projects, no doc open. */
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
		this.canvas.editBoard((doc, origin, author) => (made = addDoc(doc, author, origin)), "add doc");
		if (made) this.open((made as DocMeta).id);
		return made;
	}

	rename(docId: string, title: string): void {
		this.canvas.editBoard((doc, origin) => void renameDoc(doc, docId, title, origin), "rename doc");
	}

	/** Deletes a doc, the last one too; the overview takes the place of the doc that was open. */
	remove(docId: string): void {
		this.deleting = null;
		const meta = this.docs.find((d) => d.id === docId);
		if (!this.canvas.editBoard((doc, origin) => void deleteDoc(doc, docId, origin), "delete doc")) return;
		if (this.docId === docId) this.overview();
		this.host.toast(`Deleted "${meta?.title || "Untitled"}"`);
	}

	/** Puts a doc away under "Archived", or brings it back to the board's docs. */
	archive(docId: string, archived = true): void {
		const meta = this.docs.find((d) => d.id === docId);
		if (!this.canvas.editBoard((doc, origin) => void archiveDoc(doc, docId, archived, origin), archived ? "archive doc" : "restore doc")) return;
		if (archived && this.docId === docId) this.overview();
		this.host.toast(archived ? `Archived "${meta?.title || "Untitled"}"` : `Restored "${meta?.title || "Untitled"}"`);
	}

	reorder(ids: string[]): void {
		this.canvas.editBoard((doc, origin) => reorderDocs(doc, ids, origin), "reorder docs");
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
			this.canvas.editBoard((doc, origin) => void suggestDocNames(doc, docId, result.suggestions, Date.now(), origin), "suggest names");
		} catch {
			// Names from the first line of text, when the agent cannot be asked.
			const first = text.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
			const words = first.split(/\s+/).slice(0, 5).join(" ").replace(/[.,:;!?]+$/, "");
			if (words) this.canvas.editBoard((doc, origin) => void suggestDocNames(doc, docId, [words], Date.now(), origin), "suggest names");
		} finally {
			this.naming.delete(docId);
		}
	}

	#autoName(): void {
		const now = Date.now();
		for (const meta of this.docs) if (meta.naming === "suggested" && meta.autoNameAt && Date.parse(meta.autoNameAt) <= now) this.canvas.editBoard((doc, origin) => void autoNameDoc(doc, meta.id, now, origin), "name doc");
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

	toggleDocChats(docId: string): void {
		const next = new Set(this.expandedDocs);
		if (!next.delete(docId)) next.add(docId);
		this.expandedDocs = next;
	}

	fold(groupId: string): void {
		const next = new Set(this.folded);
		// From the first fold on, what is folded is this person's: empty groups included.
		if (!this.#savedFolds) for (const g of this.groups) if (g.count === 0 && g.id !== groupId) next.add(g.id);
		this.#savedFolds = true;
		if (!next.delete(groupId)) next.add(groupId);
		this.folded = next;
		storage.set(`yard:board-folds:${this.host.userId}:${this.host.boardId()}`, JSON.stringify([...next]));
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

	navDocs(chats: (docId: string) => BoardNavDoc["chats"], expanded: ReadonlySet<string>): BoardNavDoc[] {
		return this.docs.map((d) => ({
			archived: !!d.archived,
			id: d.id,
			title: d.title || "Untitled",
			untitled: !d.title || d.naming !== "named",
			naming: d.naming !== "named",
			open: d.id === this.docId,
			ticked: this.picked.isDoc(d.id),
			chats: chats(d.id),
			expanded: expanded.has(d.id),
		}));
	}

	#savedFolds = false;

	navGroups(): BoardNavGroup[] {
		return this.groups
			.filter((g) => g.id !== "uploads")
			.map((g) => ({
				id: g.id,
				label: g.label,
				icon: ICON[g.id],
				count: g.count,
				// Until this person folds something themselves, an empty group stays folded.
				folded: this.folded.has(g.id) || (!this.#savedFolds && g.count === 0),
				files: g.id === "research" ? this.#tree(g.blocks) : g.blocks.map((b) => this.#navFile(b, 0)),
			}));
	}

	#navFile(b: Block, depth: number): BoardNavFile {
		const fresh = b.by === "Agent" && !!b.createdAt && Date.now() - Date.parse(b.createdAt) < 24 * 3600_000;
		return {
			id: b.id,
			title: this.titleOf(b),
			icon: blockIcon(b),
			thumb: b.type === "image" && b.file ? this.host.fileUrl(b.file) : undefined,
			meta: this.metaOf(b),
			open: this.opened.includes(b.id) && this.shown === b.id,
			ticked: this.picked.isBlock(b.id),
			depth,
			fresh,
		};
	}

	/** Research as its folders: each topic, the folders in it, then its files. */
	#tree(blocks: readonly Block[]): BoardNavFile[] {
		const out: BoardNavFile[] = [];
		const walk = (path: string, depth: number) => {
			const inside = blocks.filter((b) => b.folder === path);
			const below = blocks.filter((b) => b.folder?.startsWith(`${path}/`));
			const children = [...new Set(below.map((b) => b.folder!.slice(path.length + 1).split("/")[0]!))].sort();
			for (const name of children) {
				const sub = `${path}/${name}`;
				const all = blocks.filter((b) => b.folder === sub || b.folder?.startsWith(`${sub}/`));
				out.push({ id: `folder:${sub}`, title: name, icon: "folder", depth, folder: { count: all.length }, fresh: all.some((b) => b.by === "Agent" && !!b.createdAt && Date.now() - Date.parse(b.createdAt) < 24 * 3600_000) });
				walk(sub, depth + 1);
			}
			for (const b of inside) out.push(this.#navFile(b, depth));
		};
		walk("Research", 0);
		return out;
	}

	// ── Opening files beside the chats ────────────────────────────────────

	openFile(blockId: string): void {
		if (!this.opened.includes(blockId)) this.opened = [...this.opened, blockId];
		this.shown = blockId;
	}

	closeFile(blockId: string): void {
		this.opened = this.opened.filter((id) => id !== blockId);
		if (this.shown === blockId) this.shown = null;
	}

	// ── Placing and filing ────────────────────────────────────────────────

	/** Places blocks in a doc (the open one by default). One block is an embed, several a Cards block. */
	place(blockIds: string[], at: PlaceAt = "end", docId = this.docId): boolean {
		if (!docId || !blockIds.length) return false;
		return this.canvas.editBoard((doc, origin) => void placeInDoc(doc, docId, blockIds, at, origin), blockIds.length > 1 ? "place cards" : "place");
	}

	/** Moves blocks out of Uploads into a folder, or to their kind's group (null). */
	file(blockIds: string[], folder: string | null): boolean {
		return this.canvas.editBoard((doc, origin) => void fileBlocks(doc, blockIds, folder, origin), "move");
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
