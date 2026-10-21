import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { addBlock, keepsDocs, fileBlocks, folderCounts, placeInDoc, blockTitle, docsMap, pageFragment, readDocs, renameDoc, hasNoteText, manifestView, parseManifest, PROTOTYPE_MANIFEST, PrototypeScreen, roundArrived, specSummary, arrange, arrangeTree, Block, type BlockOf, keepFolds, type Outline, parseOutline, treeHeightFor, treeSize, boxOf, CanvasSettings, type CanvasSnapshot, blocksMap, clampSize, codeHeightFor, connectBlocks, DEFAULT_WIDTH, Edge, edgesMap, getBlock, groupBlocks, groupSize, heightOf, isGroupable, isMonitorBlock, monitorBlockTypeOf, monitorIdOf, moveBlocks, moveIntoContext, moveOutOfContext, docIds, type MeasureBlock, nearestFreeSpot, NOTE_MAX_HEIGHT, NoteFile, noteFilePath, noteFragmentName, noteHeightFor, noteSizeFor, overlapsAny, placeNew, readBlocks, readEdges, readSettings, setLayout, settingsMap, SPEC_FRAGMENT, spotBeside, updateBlock } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown, isRepoSlug, titleFromMarkdown, writeReference } from "@yard/shared/doc";
import { mimeFor, newId, PROGRESS_FILE, parseProgressFile, type ProjectProgress, readReport, REPORT_FILE } from "@yard/shared";
import { merge3, resolveHunks } from "@yard/shared/merge";
import type { DocRef, GitAuthor, WorkspaceAccount } from "@yard/shared/protocol";
import * as Y from "yjs";
import { safeCopy, safeList, safeMkdir, safeRead, safeReadFrom, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import { CANVAS_REQUEST_DIR, CanvasRequest, type CanvasResult, RequestName } from "./canvas-requests.ts";
import { isMigrated, migrateTabsToDocs, type TabSource } from "./migrate-docs.ts";
import { DOCS_DIR, DOCS_INDEX, docFiles, docFileText, docOfFile, formerFiles, parseDocIndex, readDocFile } from "./docs-files.ts";

const MATERIALIZE_MS = 1_500;
const AUTOSAVE_MS = 20_000;
const POLL_MS = 1_500;

/** Below this much space to a neighbour, a block an agent resized is moved clear of it. */
const MIN_GAP = 20;

/** Where a block ended up, for the agent's answer: its box (the height as drawn or as best guessed). */
const placed = (block: Block, measure: MeasureBlock, relocated = false) => ({ ...boxOf(block, measure), ...(relocated ? { relocated: true as const } : {}) });

const hash = (text: string) => createHash("sha1").update(text).digest("hex");
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

export interface DocStoreDeps {
	/** Directory of the canvas: the workspace home, a sheet's directory (`~/sheets/<id>`), or a container directory. */
	dirFor(ref: DocRef): { account: WorkspaceAccount; dir: string };
	/** Gives files the runner wrote to the workspace user. */
	chown(path: string, account: WorkspaceAccount): void;
	/** Commits everything tracked in `dir`. Returns the new head, or null when nothing changed. */
	commit(ref: DocRef, dir: string, message: string, author: GitAuthor): Promise<string | null>;
	restore(ref: DocRef, dir: string, sha: string, author: GitAuthor): Promise<string>;
	head(ref: DocRef, dir: string): Promise<string | null>;
	emitUpdate(ref: DocRef, update: string): void;
	emitDirty(ref: DocRef, changes: string[], blocks: number): void;
	emitHistory(ref: DocRef, head: string): void;
	/** A project's progress file (`.yard/progress.md`) changed, appeared or went away. */
	emitProgress?(ref: DocRef, progress: ProjectProgress | null): void;
	/** A project's report (`.yard/report.md`) was written, changed or went away. */
	emitReport?(ref: DocRef, report: string | null): void;
	/**
	 * A note file (or spec.md) was changed on disk while the document had edits of its own that were not written
	 * yet, and the two could not be merged. The document's text is written; the file's is handed over here to be kept.
	 */
	conflict?(ref: DocRef, account: WorkspaceAccount, input: { path: string; blockId: string | null; base: string; ours: string; theirs: string; author: GitAuthor }): void;
	/** Files changed on disk: schedule a bucket sync. */
	touched(account: WorkspaceAccount): void;
	/** A canvas directory vanished (see `evict`); the API can bring the workspace back. */
	rootGone?(ref: DocRef): void;
	timings?: { materializeMs?: number; autosaveMs?: number; pollMs?: number };
}

// Everything below is relative to a canvas directory the workspace user controls, and is only ever
// touched through `fs/safe.ts`: the runner usually runs as root and must not follow a planted symlink.
const META_DIR = ".yard/canvas";
/** The canvas's connectors and settings, beside the block metadata (neither parses as a block). */
const EDGES_FILE = `${META_DIR}/edges.json`;
const SETTINGS_FILE = `${META_DIR}/settings.json`;
/** A meta file's text as a value; undefined for none or a broken one. */
const safeJson = (text: string | undefined): unknown => {
	try {
		return text === undefined ? undefined : JSON.parse(text);
	} catch {
		return undefined;
	}
};
const STATE_FILE = ".yard/docs/canvas.ybin";
const SNAPSHOT_FILE = ".yard/snapshot.json";

const DEFAULT_AUTHOR: GitAuthor = { name: "Yard", email: "yard@localhost" };

/** One canvas document, authoritative on the runner, mirrored to plain files. */
/** What each block is called now, for the labels of its embeds in a doc's file (a note: its first line), whatever it was called when placed. */
function embedTitles(doc: Y.Doc): Map<string, string> {
	return new Map(
		readBlocks(doc).map((b) => [b.id, hasNoteText(b) ? (b.type === "spec" ? specSummary(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))).title : titleFromMarkdown(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))), "")) || blockTitle(b) : blockTitle(b)]),
	);
}

export class CanvasDoc {
	readonly doc = new Y.Doc();
	/** Content hashes of files as last written or read, so the watcher can tell our writes from someone else's. */
	readonly files = new Map<string, string>();
	/** Text of each note file (and spec.md) as last written or read: what a change on disk is merged against. */
	readonly texts = new Map<string, string>();
	/** Serialized block metadata as last written. */
	readonly metas = new Map<string, string>();
	/** What changed since the last commit, in words. */
	dirty: string[] = [];
	lastAuthor: GitAuthor = DEFAULT_AUTHOR;
	materializeTimer: ReturnType<typeof setTimeout> | null = null;
	autosaveTimer: ReturnType<typeof setTimeout> | null = null;
	pollTimer: ReturnType<typeof setInterval> | null = null;
	/** Hash of the progress file as last reported; "" once it was seen missing, undefined before the first look. */
	progressHash: string | undefined;
	/** The same for the report file. */
	reportHash: string | undefined;
	fresh = false;
	busy: Promise<unknown> = Promise.resolve();

	constructor(
		readonly ref: DocRef,
		readonly account: WorkspaceAccount,
		readonly dir: string,
	) {}

	get id(): string {
		return this.ref.container ? docIds.container(this.ref.workspaceId, this.ref.container) : docIds.sheet(this.ref.workspaceId, this.ref.sheet ?? null);
	}

	/** Where repositories are, for an excerpt: the workspace home (`repos/<slug>`), also for a sheet (`~/sheets/<id>` is two levels down). */
	get workspaceDir(): string {
		return this.ref.sheet ? dirname(dirname(this.dir)) : this.dir;
	}

	get metaDir(): string {
		return join(this.dir, META_DIR);
	}

	get stateFile(): string {
		return join(this.dir, STATE_FILE);
	}
}

/**
 * Holds the authoritative copy of every open canvas document and keeps it in
 * step with files: block metadata in `.yard/canvas/<id>.json`, notes as
 * markdown, a container's spec as `spec.md`. Edits arriving from the API are
 * written out shortly after; edits made to those files on disk (by an agent
 * or in a terminal) are merged back into the document.
 */
export class DocStore {
	private readonly docs = new Map<string, CanvasDoc>();
	private readonly loading = new Map<string, Promise<CanvasDoc>>();

	constructor(private readonly deps: DocStoreDeps) {}

	/** Only the identifying fields: callers pass whole RPC params. */
	private ref(ref: DocRef): DocRef {
		return { workspaceId: ref.workspaceId, container: ref.container ?? null, sheet: ref.container ? null : (ref.sheet ?? null) };
	}

	private key(ref: DocRef): string {
		return `${ref.workspaceId}:${ref.container ?? ""}:${ref.container ? "" : (ref.sheet ?? "")}`;
	}

	private write(entry: CanvasDoc, relPath: string, content: string): boolean {
		const digest = hash(content);
		if (entry.files.get(relPath) === digest && safeRead(entry.dir, relPath) !== null) return false;
		if (!this.put(entry, relPath, content)) return false;
		entry.files.set(relPath, digest);
		entry.texts.set(relPath, content);
		return true;
	}

	/** Writes a file of this canvas for the workspace user. A path that would leave the canvas directory is refused, not written. */
	private put(entry: CanvasDoc, relPath: string, content: string | Uint8Array): boolean {
		try {
			this.ensureDir(entry, dirname(relPath));
			this.deps.chown(safeWrite(entry.dir, relPath, content), entry.account);
			return true;
		} catch (err) {
			log.warn("canvas_write_refused", { doc: entry.id, path: relPath, error: (err as Error).message });
			// The whole canvas directory is gone (not a refused symlink): stop writing into it on every edit and autosave.
			if ((err as { code?: string }).code === "not_found" && !existsSync(entry.dir)) this.evict(entry);
			return false;
		}
	}

	/**
	 * Makes the directories down to `relDir` that are missing, each given to the workspace user. Left to `safeWrite`,
	 * they would be made by the runner (usually root), and the agent could not add a file beside the one written: the
	 * first note of a new sheet made its `canvas/` unwritable for the agent.
	 */
	private ensureDir(entry: CanvasDoc, relDir: string): void {
		let rel = "";
		for (const part of relDir.split("/")) {
			if (!part || part === ".") continue;
			rel = rel ? `${rel}/${part}` : part;
			if (!existsSync(join(entry.dir, rel))) this.deps.chown(safeMkdir(entry.dir, rel), entry.account);
		}
	}

	/** Forgets a document whose directory vanished. The API's replica stays the live copy and is adopted on the next load. */
	private evict(entry: CanvasDoc): void {
		if (this.docs.get(this.key(entry.ref)) !== entry) return;
		log.error("doc_root_gone", { doc: entry.id, dir: entry.dir, blocks: readBlocks(entry.doc).length });
		this.close(entry);
		this.docs.delete(this.key(entry.ref));
		this.deps.rootGone?.(entry.ref);
	}

	/** The document for `ref`, loading it from saved state or from the files on first use. */
	open(ref: DocRef): Promise<CanvasDoc> {
		const key = this.key(ref);
		const existing = this.docs.get(key);
		if (existing) return Promise.resolve(existing);
		let loading = this.loading.get(key);
		if (!loading) {
			loading = this.load(ref).finally(() => this.loading.delete(key));
			this.loading.set(key, loading);
		}
		return loading;
	}

	private async load(input: DocRef): Promise<CanvasDoc> {
		const ref = this.ref(input);
		const { account, dir } = this.deps.dirFor(ref);
		const entry = new CanvasDoc(ref, account, dir);
		// `canvas/` too: the agent writes new notes there, and a sheet's could have been made by the runner before.
		for (const d of ["canvas", ".yard", META_DIR, dirname(STATE_FILE)]) this.deps.chown(safeMkdir(dir, d), account);

		const saved = safeRead(dir, STATE_FILE, 256 * 1024 * 1024);
		if (saved) {
			try {
				Y.applyUpdate(entry.doc, saved, "load");
			} catch (err) {
				log.warn("doc_state_unreadable", { doc: entry.id, error: String(err) });
			}
		} else {
			entry.fresh = true;
		}
		// Bring the document in line with the files: on first load this builds it; later it picks up edits made while it was closed.
		this.reconcileFromFiles(entry, "load");
		this.snapshotBaseline(entry);
		this.attach(entry);
		this.docs.set(this.key(ref), entry);
		return entry;
	}

	/** Remembers the current files as "what the document already knows", so they are not reported as changes. */
	private snapshotBaseline(entry: CanvasDoc): void {
		for (const block of readBlocks(entry.doc)) entry.metas.set(block.id, JSON.stringify(block));
	}

	private attach(entry: CanvasDoc): void {
		entry.doc.on("update", (update: Uint8Array, origin: unknown) => {
			// Edits that did not come from the API (files changed on disk, title caches) are sent up to it.
			if (origin !== "api" && origin !== "load") this.deps.emitUpdate(entry.ref, b64(update));
			if (origin !== "load") this.scheduleMaterialize(entry);
		});
		entry.pollTimer = setInterval(() => {
			entry.busy = entry.busy.then(() => this.pollFiles(entry)).catch((err) => log.warn("doc_poll_failed", { doc: entry.id, error: String(err) }));
		}, this.deps.timings?.pollMs ?? POLL_MS);
	}

	private scheduleMaterialize(entry: CanvasDoc): void {
		if (entry.materializeTimer) clearTimeout(entry.materializeTimer);
		entry.materializeTimer = setTimeout(() => {
			entry.materializeTimer = null;
			try {
				this.materialize(entry);
			} catch (err) {
				log.error("doc_materialize_failed", { doc: entry.id, error: String(err) });
			}
		}, this.deps.timings?.materializeMs ?? MATERIALIZE_MS);
	}

	/** Reads block metadata and markdown from disk into the document, changing only what differs. */
	private reconcileFromFiles(entry: CanvasDoc, origin: string): void {
		const { doc, dir } = entry;
		const onDisk = new Map<string, Block>();
		for (const name of safeList(dir, META_DIR)) {
			if (!name.endsWith(".json")) continue;
			try {
				const parsed = Block.safeParse(JSON.parse(safeReadText(dir, `${META_DIR}/${name}`) ?? ""));
				if (parsed.success) onDisk.set(parsed.data.id, parsed.data);
			} catch {
				// A half-written or hand-broken metadata file is ignored, not fatal.
			}
		}
		doc.transact(() => {
			const map = blocksMap(doc);
			for (const id of [...map.keys()]) if (!onDisk.has(id)) map.delete(id);
			for (const [id, block] of onDisk) {
				const live = map.get(id) as Block | undefined;
				// A note's metadata file also carries the title cached from its text, which the live block never gets
				// (see materialize); that alone is not a difference, or the rewrite would undo edits not yet written out.
				const comparable = live && hasNoteText(block) && live.type === block.type ? { ...block, title: live.title } : block;
				if (JSON.stringify(live) !== JSON.stringify(comparable)) map.set(id, block);
			}
		}, origin);
		this.reconcileEdges(entry, origin);
		for (const block of onDisk.values()) {
			if (!hasNoteText(block)) continue;
			const rel = noteFilePath(block);
			const text = safeReadText(dir, rel) ?? "";
			entry.files.set(rel, hash(text));
			entry.texts.set(rel, text);
			const fragment = doc.getXmlFragment(noteFragmentName(block.id));
			if (fragmentToMarkdown(fragment) !== text) applyMarkdownToFragment(fragment, text, origin);
		}
		if (entry.ref.container) {
			const text = safeReadText(dir, "spec.md") ?? "";
			entry.files.set("spec.md", hash(text));
			entry.texts.set("spec.md", text);
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			if (fragmentToMarkdown(fragment) !== text) applyMarkdownToFragment(fragment, text, origin);
		}
		if (!entry.ref.container) this.reconcileDocs(entry, origin);
	}

	/**
	 * A document's docs as their files say (`.yard/docs.json` and `docs/<id prefix>-<slug>.md`), when the index is there: the files
	 * win, as block metadata does. A document without the index keeps what it holds.
	 */
	private reconcileDocs(entry: CanvasDoc, origin: string): void {
		const { doc, dir } = entry;
		const indexText = safeReadText(dir, DOCS_INDEX);
		const index = parseDocIndex(indexText);
		if (!index) return;
		doc.transact(() => {
			const map = docsMap(doc);
			for (const id of [...map.keys()]) if (!index.some((e) => e.id === id)) map.delete(id);
			for (const { file: _file, formerFiles: _former, ...meta } of index) if (JSON.stringify(map.get(meta.id)) !== JSON.stringify(meta)) map.set(meta.id, meta);
		}, origin);
		entry.metas.set(DOCS_INDEX, indexText!);
		for (const { id, file } of index) {
			const text = safeReadText(dir, file);
			if (text === null) continue;
			entry.files.set(file, hash(text));
			entry.texts.set(file, text);
			const page = pageFragment(doc, id);
			const body = readDocFile(text).page;
			if (fragmentToMarkdown(page) !== body) applyMarkdownToFragment(page, body, origin);
		}
	}

	/** Writes a document's docs out: one Markdown file per doc and the index. Returns what changed, in words. */
	private materializeDocs(entry: CanvasDoc): string[] {
		const { doc } = entry;
		// A doc's file an agent edited since the last look is read first: an edit of the document that arrives meanwhile
		// (a canvas or a block placed in the doc) is written out over the file, and would otherwise undo that edit.
		if (!entry.ref.container) this.pollDocs(entry);
		const docs = readDocs(doc);
		const changes: string[] = [];
		const files = docFiles(docs);
		const before = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? [];
		const titles = embedTitles(doc);
		if (!docs.length && !before.length) return changes;
		for (const meta of docs) {
			const file = files.get(meta.id)!;
			const text = docFileText(meta, labelEmbeds(fragmentToMarkdown(pageFragment(doc, meta.id)), titles));
			if (this.write(entry, file, text) && before.some((e) => e.id === meta.id)) changes.push(`Edited the doc ${meta.title || "Untitled"}`);
		}
		// A doc that went, or was renamed to another file: its old file goes. A renamed doc's old text is kept, as the base
		// to merge against when an agent still writes to that path (see `pollDocs`).
		const taken = new Set(files.values());
		for (const old of before) {
			if (files.get(old.id) === old.file) continue;
			if (!taken.has(old.file)) safeRemove(entry.dir, old.file);
			entry.files.delete(old.file);
			if (!files.has(old.id)) {
				entry.texts.delete(old.file);
				changes.push(`Deleted the doc ${old.title || "Untitled"}`);
			}
		}
		for (const meta of docs) if (!before.some((e) => e.id === meta.id)) changes.push(`Added the doc ${meta.title || "Untitled"}`);
		const indexText = `${JSON.stringify(
			docs.map((meta) => {
				const file = files.get(meta.id)!;
				const former = formerFiles(
					before.find((e) => e.id === meta.id),
					file,
					taken,
				);
				return { ...meta, file, ...(former.length ? { formerFiles: former } : {}) };
			}),
			null,
			2,
		)}\n`;
		if (entry.metas.get(DOCS_INDEX) !== indexText && this.put(entry, DOCS_INDEX, indexText)) entry.metas.set(DOCS_INDEX, indexText);
		return changes;
	}

	/**
	 * An image or file block of the library filed into a folder: its file moves to `files/<folder>/<name>` in the workspace
	 * home. The block keeps its id, so the docs and chats that use it keep working.
	 */
	private moveFiledFiles(entry: CanvasDoc): void {
		if (entry.ref.container) return;
		const files = this.filesDir(entry);
		for (const block of readBlocks(entry.doc)) {
			if ((block.type !== "image" && block.type !== "file") || !block.folder || !block.file || block.uploading) continue;
			const folder = `files/${block.folder}`;
			if (block.file.startsWith(`${folder}/`)) continue;
			const name = block.file.split("/").pop()!;
			let target = `${folder}/${name}`;
			if (safeRead(files, target, 1) !== null) target = `${folder}/${block.id.slice(-8)}-${name}`;
			try {
				let rel = "";
				for (const part of folder.split("/")) {
					rel = rel ? `${rel}/${part}` : part;
					if (!existsSync(join(files, rel))) this.deps.chown(safeMkdir(files, rel), entry.account);
				}
				if (!safeCopy(files, block.file, files, target)) continue;
				this.deps.chown(join(files, target), entry.account);
				safeRemove(files, block.file);
			} catch (err) {
				log.warn("doc_file_move_failed", { doc: entry.id, block: block.id, error: (err as Error).message });
				continue;
			}
			updateBlock(entry.doc, block.id, { file: target } as Partial<Block>, "file");
		}
	}

	/**
	 * A doc file edited on disk (by an agent, or by hand): its page, and its title when the heading changed, go into the
	 * document. So does what was written to a path the doc's file had before a rename (the last one written, not moved
	 * yet, any other file of `docs/` that starts with the doc's id prefix, and those `.yard/docs.json` lists as
	 * `formerFiles`): an agent given that path keeps writing there, and its write-up would otherwise land in a file no
	 * doc reads.
	 */
	private pollDocs(entry: CanvasDoc): void {
		const { doc, dir } = entry;
		const docs = readDocs(doc);
		const files = docFiles(docs);
		const index = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? [];
		const taken = new Set(files.values());
		for (const meta of docs) {
			const listed = index.find((e) => e.id === meta.id);
			for (const former of listed ? [listed.file, ...(listed.formerFiles ?? [])] : []) if (!taken.has(former)) this.adoptFormerFile(entry, meta.id, former);
		}
		for (const name of safeList(dir, DOCS_DIR)) {
			const rel = `${DOCS_DIR}/${name}`;
			const owner = taken.has(rel) ? null : docOfFile(rel, docs);
			if (owner) this.adoptFormerFile(entry, owner.id, rel);
		}
		for (const meta of readDocs(doc)) {
			const rel = files.get(meta.id)!;
			const text = safeReadText(dir, rel);
			if (text === null || entry.files.get(rel) === hash(text)) continue;
			// Not written by us yet (a doc made a moment ago): the next write-out puts it there.
			if (!entry.files.has(rel)) continue;
			// The doc changed too since its file was last written (a canvas or a block placed in it a moment ago): the
			// file's edit and the doc's are merged, as for a note. Lines both added at the same place are kept, the file's
			// first. When the two changed the same lines, the file wins, as it always did.
			const base = entry.texts.get(rel);
			const ours = docFileText(meta, labelEmbeds(fragmentToMarkdown(pageFragment(doc, meta.id)), embedTitles(doc)));
			const merged = base !== undefined && base !== ours && ours !== text ? merge3(base, text, ours) : null;
			const addedOnly = !!merged && merged.hunks.every((hunk) => hunk.kind !== "conflict" || hunk.base.length === 0);
			if (merged && !addedOnly) log.info("doc_page_conflict", { doc: entry.id, path: rel });
			entry.files.set(rel, hash(text));
			entry.texts.set(rel, text);
			const { title, page } = readDocFile(merged && addedOnly ? resolveHunks(merged.hunks, () => "both") : text);
			doc.transact(() => {
				applyMarkdownToFragment(pageFragment(doc, meta.id), page, "file");
				if (title && title !== meta.title && title !== "Untitled") renameDoc(doc, meta.id, title, "file");
			}, "file");
		}
	}

	/**
	 * A path a doc's file had before a rename, written to since: its page is merged into the doc's, as an edit of the
	 * doc's own file is, and the file goes (the doc's file now is where the text is). Its heading is the old title and is
	 * not taken.
	 */
	private adoptFormerFile(entry: CanvasDoc, docId: string, rel: string): void {
		const { doc, dir } = entry;
		const text = safeReadText(dir, rel);
		if (text === null || entry.files.get(rel) === hash(text)) return;
		const base = entry.texts.get(rel);
		const ours = labelEmbeds(fragmentToMarkdown(pageFragment(doc, docId)), embedTitles(doc));
		const theirs = readDocFile(text).page;
		const baseText = base === undefined ? undefined : readDocFile(base).page;
		const merged = baseText !== undefined && baseText !== ours && ours !== theirs ? merge3(baseText, theirs, ours) : null;
		const addedOnly = !!merged && merged.hunks.every((hunk) => hunk.kind !== "conflict" || hunk.base.length === 0);
		log.info("doc_former_file_adopted", { doc: entry.id, docId, path: rel, conflict: !!merged && !addedOnly });
		applyMarkdownToFragment(pageFragment(doc, docId), merged && addedOnly ? resolveHunks(merged.hunks, () => "both") : theirs, "file");
		safeRemove(dir, rel);
		entry.files.delete(rel);
		entry.texts.set(rel, text);
	}

	/**
	 * Connectors and settings as their files say, when the files are there (an agent or `git restore` may have changed
	 * them): the files win, as block metadata does. A canvas without the files keeps what its document holds.
	 */
	private reconcileEdges(entry: CanvasDoc, origin: string): void {
		const { doc, dir } = entry;
		const edgesText = safeReadText(dir, EDGES_FILE);
		if (edgesText !== null) {
			let parsed: unknown = [];
			try {
				parsed = JSON.parse(edgesText);
			} catch {
				// A broken file is left for the next write to replace.
			}
			const onDisk = new Map((Array.isArray(parsed) ? parsed : []).flatMap((e) => (Edge.safeParse(e).success ? [[Edge.parse(e).id, Edge.parse(e)] as const] : [])));
			doc.transact(() => {
				const map = edgesMap(doc);
				for (const id of [...map.keys()]) if (!onDisk.has(id)) map.delete(id);
				for (const [id, edge] of onDisk) if (JSON.stringify(map.get(id)) !== JSON.stringify(edge)) map.set(id, edge);
			}, origin);
			entry.metas.set(EDGES_FILE, edgesText);
		} else if (entry.metas.has(EDGES_FILE)) {
			// Written once and gone now (a restore to before there were any): the connectors go too.
			doc.transact(() => edgesMap(doc).clear(), origin);
			entry.metas.delete(EDGES_FILE);
		}
		const settingsText = safeReadText(dir, SETTINGS_FILE);
		if (settingsText !== null) {
			try {
				const settings = CanvasSettings.parse(JSON.parse(settingsText));
				const map = settingsMap(doc);
				doc.transact(() => {
					// A value the file does not hold and the document never had (an empty list) is not written into the document.
					for (const [key, value] of Object.entries(settings)) if (JSON.stringify(map.get(key)) !== JSON.stringify(value) && !(Array.isArray(value) && value.length === 0 && !map.has(key))) map.set(key, value);
				}, origin);
			} catch {
				// As above.
			}
			entry.metas.set(SETTINGS_FILE, settingsText);
		}
	}

	/** Writes the document out to files and records, in words, what changed. */
	materialize(entry: CanvasDoc): void {
		const { doc } = entry;
		const blocks = readBlocks(doc);
		const changes: string[] = [];
		let moved = 0;
		const seen = new Set<string>();
		/** The blocks with note titles filled in from their text. */
		const titled: Block[] = [];

		for (const block of blocks) {
			seen.add(block.id);
			let current = block;
			if (hasNoteText(block)) {
				const markdown = this.mergeFromDisk(entry, noteFilePath(block), noteFragmentName(block.id), block.id);
				if (this.write(entry, noteFilePath(block), markdown) && entry.metas.has(block.id)) changes.push(`Edited ${titleFromMarkdown(markdown, "") || block.type}`);
				// The first line is kept as the note's title in its metadata file and in the offline copy, but never
				// written back into the live block: a block is one value in the document, so a write from here
				// would race with (and could undo) someone moving or resizing it at the same moment.
				const title = block.type === "spec" ? specSummary(markdown).title : titleFromMarkdown(markdown, "");
				if (title !== block.title) current = { ...block, title };
			}
			titled.push(current);
			const serialized = JSON.stringify(current);
			const previous = entry.metas.get(block.id);
			if (previous === serialized) continue;
			if (!this.put(entry, `${META_DIR}/${block.id}.json`, `${JSON.stringify(current, null, 2)}\n`)) continue;
			entry.metas.set(block.id, serialized);
			if (!previous) {
				changes.push(`Added ${describe(current)}`);
			} else {
				const before = JSON.parse(previous) as Block;
				const onlyGeometry = withoutGeometry(before) === withoutGeometry(current);
				if (onlyGeometry) moved++;
				else if (before.parent !== current.parent) changes.push(current.parent ? `Moved ${describe(current)} into a context` : `Moved ${describe(current)} out of a context`);
				else if (current.type === "container" && before.type === "container" && before.links.length !== current.links.length) changes.push(`Linked blocks to ${current.title}`);
				else if (!(hasNoteText(current) && before.type === current.type && before.title !== current.title)) changes.push(`Edited ${describe(current)}`);
			}
		}
		for (const [id, serialized] of [...entry.metas]) {
			if (seen.has(id) || id === EDGES_FILE || id === SETTINGS_FILE || id === DOCS_INDEX) continue;
			const gone = JSON.parse(serialized) as Block;
			safeRemove(entry.dir, `${META_DIR}/${id}.json`);
			if (hasNoteText(gone)) {
				safeRemove(entry.dir, noteFilePath(gone));
				entry.files.delete(noteFilePath(gone));
			}
			entry.metas.delete(id);
			changes.push(`Deleted ${describe(gone)}`);
		}
		if (moved) changes.push(`Moved ${moved} block${moved === 1 ? "" : "s"}`);
		if (!entry.ref.container) {
			changes.push(...this.materializeDocs(entry));
			this.moveFiledFiles(entry);
		}

		// Connectors and settings: one file each, written only when they changed (and not at all for a canvas that never had any).
		const edges = readEdges(doc).sort((a, b) => a.id.localeCompare(b.id));
		const edgesText = `${JSON.stringify(edges, null, 2)}\n`;
		const hadEdges = entry.metas.get(EDGES_FILE);
		if ((edges.length || hadEdges !== undefined) && hadEdges !== edgesText && this.put(entry, EDGES_FILE, edgesText)) {
			const before = countEdges(hadEdges);
			entry.metas.set(EDGES_FILE, edgesText);
			if (edges.length > before) changes.push(`Connected ${edges.length - before} pair${edges.length - before === 1 ? "" : "s"} of blocks`);
			else if (edges.length < before) changes.push(`Removed ${before - edges.length} connector${before - edges.length === 1 ? "" : "s"}`);
			else changes.push("Edited connectors");
		}
		const settings = settingsMap(doc).size ? readSettings(doc) : null;
		// An empty list of left-out pins is not written: a canvas's file stays as it was before projects could leave pins out.
		const settingsText = settings ? `${JSON.stringify(settings.excludedPins.length ? settings : { ...settings, excludedPins: undefined }, null, 2)}\n` : null;
		const settingsBefore = entry.metas.get(SETTINGS_FILE);
		if (settingsText && settingsBefore !== settingsText && this.put(entry, SETTINGS_FILE, settingsText)) {
			entry.metas.set(SETTINGS_FILE, settingsText);
			// Which setting it was: the layout, or the pinned blocks a project leaves out of its context.
			const was = CanvasSettings.safeParse(safeJson(settingsBefore)).data ?? null;
			if (!was || was.layout !== settings!.layout) changes.push(`Set the layout to ${settings!.layout}`);
			else if (JSON.stringify(was.excludedPins) !== JSON.stringify(settings!.excludedPins)) changes.push("Changed which pinned blocks the project uses");
			else if (was.filingRules !== settings!.filingRules) changes.push("Edited the filing rules");
		}

		let spec: string | null = null;
		if (entry.ref.container) {
			spec = this.mergeFromDisk(entry, "spec.md", SPEC_FRAGMENT, null);
			if (this.write(entry, "spec.md", spec)) changes.push("Edited spec.md");
		}

		this.put(entry, STATE_FILE, Y.encodeStateAsUpdate(doc));
		const snapshot: CanvasSnapshot = {
			version: 1,
			docId: entry.id,
			updatedAt: new Date().toISOString(),
			blocks: titled,
			notes: Object.fromEntries(readBlocks(doc).filter(hasNoteText).map((b) => [b.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))])),
			spec,
		};
		this.put(entry, SNAPSHOT_FILE, JSON.stringify(snapshot));
		// Evicted by one of the writes above: nothing was saved, so there is nothing to report or autosave.
		if (this.docs.get(this.key(entry.ref)) !== entry) return;
		entry.fresh = false;

		if (changes.length) {
			// "Moved 2 blocks" replaces an earlier "Moved 1 block" instead of piling up.
			const merged = entry.dirty.filter((d) => !(moved && d.startsWith("Moved ") && d.includes(" block")));
			for (const change of changes) if (!merged.includes(change)) merged.push(change);
			entry.dirty = merged;
			this.deps.emitDirty(entry.ref, entry.dirty, blocks.filter((b) => b.type !== "container").length);
			this.deps.touched(entry.account);
			if (entry.autosaveTimer) clearTimeout(entry.autosaveTimer);
			entry.autosaveTimer = setTimeout(() => {
				entry.autosaveTimer = null;
				this.save(entry.ref, undefined, entry.lastAuthor).catch((err) => log.warn("autosave_failed", { doc: entry.id, error: String(err) }));
			}, this.deps.timings?.autosaveMs ?? AUTOSAVE_MS);
		}
	}

	/**
	 * The text to write for a note (or the spec), when its file may have been changed on disk since it was last
	 * written or read, while the document has edits that are not written yet (the poll waits for a pending write,
	 * so both happened in the same moment: an agent writing the file while someone types). The two are merged
	 * against the text both started from; the merge goes into the document too, so editors follow. When they
	 * cannot be merged, the document's text is written and the file's is kept in a conflict.
	 */
	private mergeFromDisk(entry: CanvasDoc, rel: string, fragmentName: string, blockId: string | null): string {
		const fragment = entry.doc.getXmlFragment(fragmentName);
		const ours = fragmentToMarkdown(fragment);
		const known = entry.files.get(rel);
		const base = entry.texts.get(rel);
		if (known === undefined || base === undefined) return ours;
		const disk = safeReadText(entry.dir, rel);
		if (disk === null || hash(disk) === known || disk === ours) return ours;
		// Nobody typed since the last write: the file simply changed, which the poll takes in as it is.
		if (ours === base) {
			entry.files.set(rel, hash(disk));
			entry.texts.set(rel, disk);
			applyMarkdownToFragment(fragment, disk, "file");
			return disk;
		}
		const result = merge3(base, ours, disk);
		if (result.clean) {
			applyMarkdownToFragment(fragment, result.text, "file");
			// The document's markdown form of the merge is what gets written.
			return fragmentToMarkdown(fragment);
		}
		log.info("doc_disk_conflict", { doc: entry.id, path: rel });
		this.deps.conflict?.(entry.ref, entry.account, { path: rel, blockId, base, ours, theirs: disk, author: entry.lastAuthor });
		return ours;
	}

	/** The block of an open canvas that shows this file (a note's text, an image or a file), if any. The document is not loaded for this. */
	blockAt(ref: DocRef, path: string): string | null {
		const entry = this.docs.get(this.key(this.ref(ref)));
		if (!entry) return null;
		for (const block of readBlocks(entry.doc)) {
			if (hasNoteText(block) ? noteFilePath(block) === path : (block.type === "image" || block.type === "file") && block.file === path) return block.id;
		}
		return null;
	}

	/** Picks up edits made to note files and spec.md on disk, and note files that appeared or vanished. */
	private async pollFiles(entry: CanvasDoc): Promise<void> {
		if (entry.materializeTimer) return; // our own write is pending; look again next tick
		const { doc, dir } = entry;
		const notes = readBlocks(doc).filter(hasNoteText);
		const known = new Set(notes.map((b) => noteFilePath(b)));

		for (const block of notes) {
			const rel = noteFilePath(block);
			const text = safeReadText(dir, rel);
			if (text === null) {
				// Removed on disk after we had written it: the block goes too.
				if (entry.files.has(rel)) {
					entry.files.delete(rel);
					doc.transact(() => blocksMap(doc).delete(block.id), "file");
				}
				continue;
			}
			if (entry.files.get(rel) === hash(text)) continue;
			const before = entry.texts.get(rel);
			entry.files.set(rel, hash(text));
			entry.texts.set(rel, text);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "file");
			if (before !== undefined) this.keepClear(entry, block, before, text);
			// In a container, a linked note changed on disk (by the agent) now differs from the workspace original.
			if (entry.ref.container && block.origin && !block.localEdit) doc.transact(() => blocksMap(doc).set(block.id, { ...block, localEdit: true }), "file");
		}

		// A markdown file someone dropped into canvas/ becomes a note block.
		{
			for (const name of safeList(dir, "canvas")) {
				const rel = `canvas/${name}`;
				// Only names a note may point at (see `NoteFile` in the canvas model); anything else is left alone.
				if (!NoteFile.safeParse(rel).success || known.has(rel)) continue;
				const text = safeReadText(dir, rel);
				if (text === null) continue;
				const id = newId("blk");
				// Sized for what it holds: a write-up with pictures opens wide, not as a narrow column.
				const size = noteSizeFor(text);
				const spot = this.place(entry, size.w, size.h ?? noteHeightFor(text, size.w));
				doc.transact(() => {
					blocksMap(doc).set(id, Block.parse({ id, type: "note", x: spot.x, y: spot.y, ...size, title: titleFromMarkdown(text, ""), file: rel, by: "Agent", createdAt: new Date().toISOString() }));
				}, "file");
				entry.files.set(rel, hash(text));
				entry.texts.set(rel, text);
				applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(id)), text, "file");
			}
		}

		if (!entry.ref.container) this.pollDocs(entry);
		this.applyCanvasRequests(entry);
		this.followManifests(entry);

		const specText = entry.ref.container ? safeReadText(dir, "spec.md") : null;
		if (specText !== null) {
			const text = specText;
			if (entry.files.get("spec.md") !== hash(text)) {
				entry.files.set("spec.md", hash(text));
				entry.texts.set("spec.md", text);
				applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), text, "file");
			}
		}

		if (entry.ref.container) {
			this.pollProgress(entry);
			this.pollReport(entry);
		}
	}

	/** Reports the agent's progress file when it changed. Missing from the start is not reported: there is nothing to clear. */
	private pollProgress(entry: CanvasDoc): void {
		const text = safeReadText(entry.dir, PROGRESS_FILE);
		const digest = text === null ? "" : hash(text);
		if (entry.progressHash === digest || (entry.progressHash === undefined && digest === "")) {
			entry.progressHash = digest;
			return;
		}
		entry.progressHash = digest;
		this.deps.emitProgress?.(entry.ref, parseProgressFile(text));
	}

	/** Reports the agent's report file when it changed, the same way. */
	private pollReport(entry: CanvasDoc): void {
		const report = readReport(safeReadText(entry.dir, REPORT_FILE));
		const digest = report === null ? "" : hash(report);
		if (entry.reportHash === digest || (entry.reportHash === undefined && digest === "")) {
			entry.reportHash = digest;
			return;
		}
		entry.reportHash = digest;
		this.deps.emitReport?.(entry.ref, report);
	}

	/**
	 * An agent's note that sizes itself grew with its text (the agent wrote more into its file): when it now runs
	 * into a block it did not touch before, it gets a height and scrolls, and moves when even that does not fit.
	 * Blocks a person placed by hand, and every other block, stay where they are.
	 */
	private keepClear(entry: CanvasDoc, block: Block, before: string, after: string): void {
		if (block.type !== "note" || block.by !== "Agent" || block.h !== undefined || block.parent) return;
		const was = noteHeightFor(before, block.w);
		const now = noteHeightFor(after, block.w);
		if (now <= was) return;
		const blocks = readBlocks(entry.doc);
		const measure = this.measure(entry);
		const self = new Set([block.id]);
		const old = { x: block.x, y: block.y, w: block.w, h: was };
		const newly = blocks.filter((b) => !b.parent && b.id !== block.id && !overlapsAny(old, [b], 0, measure) && overlapsAny({ ...old, h: now }, [b], 0, measure));
		if (newly.length === 0) return;
		// Past the height a note opens at by itself it scrolls, as a long note an agent writes does from the start.
		const h = now > NOTE_MAX_HEIGHT ? NOTE_MAX_HEIGHT : undefined;
		const spot = overlapsAny({ ...old, h: h ?? now }, newly, 0, measure) ? nearestFreeSpot(blocks, block.w, h ?? now, block, { measure, without: self }) : block;
		entry.doc.transact(() => blocksMap(entry.doc).set(block.id, { ...block, x: spot.x, y: spot.y, ...(h ? { h } : {}) } as Block), "file");
	}

	/** `yard-canvas extract …` from inside the box: a read-only code block beside its repo block, as "Extract to canvas" makes. */
	private applyCanvasRequests(entry: CanvasDoc): void {
		const { dir } = entry;
		for (const name of safeList(dir, CANVAS_REQUEST_DIR)) {
			if (!RequestName.test(name) || name.endsWith(".result.json")) continue;
			const rel = `${CANVAS_REQUEST_DIR}/${name}`;
			const raw = safeReadText(dir, rel);
			safeRemove(dir, rel);
			const result = this.request(entry, raw);
			try {
				this.deps.chown(safeWrite(dir, rel.replace(/\.json$/, ".result.json"), JSON.stringify(result)), entry.account);
			} catch (err) {
				log.warn("canvas_request_result_failed", { doc: entry.id, error: String(err) });
			}
			if (!result.ok) log.info("canvas_request_refused", { doc: entry.id, error: result.error });
		}
	}

	/**
	 * Where a block the runner adds goes (a note an agent wrote, an excerpt): by the canvas's layout, covering nothing.
	 * The web app places what a person adds with the same search (`placeNew`).
	 */
	private place(entry: CanvasDoc, w: number, h: number, near?: { x: number; y: number }): { x: number; y: number } {
		return placeNew(readBlocks(entry.doc), w, h, readSettings(entry.doc).layout, { measure: this.measure(entry), near });
	}

	/** Heights of the notes of a canvas as their text suggests, for placing new blocks around notes that size themselves. */
	private measure(entry: CanvasDoc): MeasureBlock {
		return (b) => (hasNoteText(b) ? noteHeightFor(entry.texts.get(noteFilePath(b)) ?? "", b.w) : undefined);
	}

	/** One request from the box: checked, then carried out. */
	private request(entry: CanvasDoc, raw: string | null): CanvasResult {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw ?? "");
		} catch {
			return { ok: false, error: "not a valid request" };
		}
		const req = CanvasRequest.safeParse(parsed);
		if (!req.success) return { ok: false, error: "not a valid request" };
		// A document that keeps docs has no canvas to place blocks on: those requests are refused there (a project's canvas keeps them).
		const docs = !entry.ref.container && keepsDocs(entry.doc);
		if (docs && (req.data.op === "size" || req.data.op === "move" || req.data.op === "connect" || req.data.op === "layout")) return { ok: false, error: "the docs have no canvas: use file/place" };
		if (!docs && (req.data.op === "file" || req.data.op === "place" || req.data.op === "docs")) return { ok: false, error: entry.ref.container ? "a project's canvas has no docs: file and place are for the workspace's docs" : "this document has no docs yet: file and place work once it has" };
		switch (req.data.op) {
			case "extract":
				return this.extract(entry, req.data);
			case "size":
				return this.size(entry, req.data);
			case "group":
				return this.group(entry, req.data);
			case "move":
				return this.move(entry, req.data);
			case "connect":
				return this.connect(entry, req.data);
			case "layout":
				return this.layout(entry, req.data);
			case "tree":
				return this.tree(entry, req.data);
			case "monitor":
				return this.monitor(entry, req.data);
			case "goal":
				return this.goal(entry, req.data);
			case "spec":
				return this.spec(entry, req.data);
			case "prototype":
				return this.prototype(entry, req.data);
			case "file":
				return this.file(entry, req.data);
			case "place":
				return this.placeBlock(entry, req.data);
			case "docs":
				return this.listDocs(entry);
		}
	}

	/**
	 * `yard-canvas file <path|block> --folder <folder>`: the block goes into that folder of the library and out
	 * of Uploads. A path that is no block yet becomes one, made by the agent: a note for `canvas/<name>.md` (in this
	 * document's directory), an image for a picture and a file for anything else (under the workspace home).
	 */
	private file(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "file" }>): CanvasResult {
		const { doc } = entry;
		let block = this.target(readBlocks(doc), req.target);
		// A path (a block id never holds a slash) that no block shows yet.
		if (!block && req.target.includes("/")) {
			const made = this.blockForPath(entry, req.target);
			if ("error" in made) return { ok: false, error: made.error };
			block = made.block;
		}
		if (!block) return { ok: false, error: `nothing in this library is ${req.target}` };
		if (block.type === "container" || block.type === "setup" || block.type === "chatlog") return { ok: false, error: `${req.target} cannot be filed` };
		const done = fileBlocks(doc, [block.id], req.folder, "file");
		if (!done.length) return { ok: false, error: `${req.folder} is not a folder name` };
		return { ok: true, blockId: block.id, folder: req.folder };
	}

	/** A block for a file the agent wrote: a note for a note file of this document, an image or a file for one under the workspace home. */
	private blockForPath(entry: CanvasDoc, path: string): { block: Block } | { error: string } {
		const { doc, dir } = entry;
		const cameFrom = { via: "agent" as const };
		if (NoteFile.safeParse(path).success) {
			const text = safeReadText(dir, path);
			if (text === null) return { error: `${path} is not a file here` };
			const size = noteSizeFor(text);
			const spot = this.place(entry, size.w, size.h ?? noteHeightFor(text, size.w));
			const block = addBlock(doc, { type: "note", x: spot.x, y: spot.y, ...size, title: titleFromMarkdown(text, ""), file: path, by: "Agent", cameFrom } as Parameters<typeof addBlock>[1], "file");
			entry.files.set(path, hash(text));
			entry.texts.set(path, text);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "file");
			return { block };
		}
		const files = this.filesDir(entry);
		const found = safeReadFrom(files, path, 0, 1);
		if (!found) return { error: `${path} is not a file in the workspace` };
		const name = path.split("/").pop()!;
		const image = mimeFor(name).startsWith("image/");
		const w = DEFAULT_WIDTH[image ? "image" : "file"];
		const spot = this.place(entry, w, heightOf({ type: image ? "image" : "file", x: 0, y: 0, w } as Block));
		const block = addBlock(doc, (image ? { type: "image", x: spot.x, y: spot.y, w, title: name, file: path, by: "Agent", cameFrom } : { type: "file", x: spot.x, y: spot.y, w, title: name, file: path, size: found.size, mime: mimeFor(name), by: "Agent", cameFrom }) as Parameters<typeof addBlock>[1], "file");
		return { block };
	}

	/** `yard-canvas place <block> --doc <doc> [--after "<heading>"]`: the block shown in that doc, at its end or at the end of a section. */
	private placeBlock(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "place" }>): CanvasResult {
		const { doc } = entry;
		const block = this.target(readBlocks(doc), req.target);
		if (!block) return { ok: false, error: `nothing in this library is ${req.target} (file it first: yard-canvas file <path> --folder <folder>)` };
		const docs = readDocs(doc);
		const want = req.doc.trim().toLowerCase();
		const meta = docs.find((d) => d.id === req.doc) ?? docs.find((d) => (d.title || "Untitled").trim().toLowerCase() === want);
		if (!meta) return { ok: false, error: `no doc ${req.doc} here. There: ${docs.map((d) => `${d.title || "Untitled"} (${d.id})`).join(", ") || "none"}` };
		const placed = placeInDoc(doc, meta.id, [block.id], req.after ? { afterHeading: req.after } : "end", "file");
		if (!placed.length) return { ok: false, error: `${req.target} could not be placed` };
		return { ok: true, blockId: block.id, docId: meta.id };
	}

	/** `yard-canvas docs`: the docs with their files, and its folders with how many blocks each. */
	private listDocs(entry: CanvasDoc): CanvasResult {
		const docs = readDocs(entry.doc);
		const files = docFiles(docs);
		return { ok: true, blockId: "", docs: docs.map((d) => ({ id: d.id, title: d.title || "Untitled", file: files.get(d.id)! })), folders: folderCounts(readBlocks(entry.doc)) };
	}

	/** Where the files a block of this canvas names are: the workspace home for every document of the workspace, the project's directory in a project. */
	private filesDir(entry: CanvasDoc): string {
		return entry.ref.sheet && !entry.ref.container ? this.deps.dirFor({ workspaceId: entry.ref.workspaceId, container: null, sheet: null }).dir : entry.dir;
	}

	/**
	 * `yard-canvas prototype <dir>`: the prototype block of the folder `dir`, made or brought up to its manifest
	 * (`prototype.json`): title, the current round's screens, the earlier rounds, the sources. Every page and picture
	 * the manifest names must be there. When the round is a new one, the comments that were sent for it become its
	 * history (`roundArrived`); one written meanwhile stays open. Without `block`, the block that shows `dir` is the
	 * one, else the only block that has no prototype yet, else a new one. The block is connected to each `links` block and
	 * to the blocks the manifest says it was made from.
	 */
	private prototype(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "prototype" }>): CanvasResult {
		const { doc } = entry;
		const files = this.filesDir(entry);
		const text = safeReadText(files, `${req.dir}/${PROTOTYPE_MANIFEST}`);
		if (text === null) return { ok: false, error: `${req.dir}/${PROTOTYPE_MANIFEST} is not a file here: write the manifest first` };
		if (text.length > 400_000) return { ok: false, error: `${req.dir}/${PROTOTYPE_MANIFEST} is too large (400 KB at most)` };
		const parsed = parseManifest(text);
		if (!parsed.ok) return { ok: false, error: parsed.error };
		const view = manifestView(parsed.manifest, req.dir);
		// What a block shows becomes a file name on the way to a browser: checked like any path on a block.
		const screensOk = [view.screens, ...view.rounds.map((r) => r.screens)].every((list) => list.every((screen) => PrototypeScreen.safeParse(screen).success));
		if (!screensOk) return { ok: false, error: "a page or picture path in the manifest is not a path inside the prototype's folder" };
		const missing = view.files.filter((path) => safeRead(files, path, 1) === null);
		if (missing.length) return { ok: false, error: `missing: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ` and ${missing.length - 5} more` : ""}. Render every page (yard-shot) before running this` };

		const blocks = readBlocks(doc);
		const targets = [...req.links.map((link) => ({ link, block: this.target(blocks, link) })), ...parsed.manifest.sources.blocks.map((link) => ({ link, block: blocks.find((b) => b.id === link), soft: true }))];
		const unknown = targets.filter((t) => !t.block && !("soft" in t)).map((t) => t.link);
		if (unknown.length) return { ok: false, error: `nothing on this canvas is ${unknown.join(", ")}` };
		const named = req.block ? blocks.find((b) => b.id === req.block) : undefined;
		if (req.block && named?.type !== "prototype") return { ok: false, error: `${req.block} is not a prototype block on this canvas` };
		// Asked without `--block`: the block that shows the folder, else the one block still waiting for its prototype
		// (what "Prototype" put in the library), so the request it came from is filled instead of left empty beside a second.
		const waiting = blocks.filter((b) => b.type === "prototype" && !b.dir && b.screens.length === 0);
		const existing = (named ?? blocks.find((b) => b.type === "prototype" && b.dir === req.dir) ?? (waiting.length === 1 ? waiting[0] : undefined)) as BlockOf<"prototype"> | undefined;
		const measure = this.measure(entry);
		let block: Block | null;
		let used = 0;
		if (existing) {
			// Rounds the block knew that the manifest no longer lists stay viewable, the one it showed until now among them.
			const kept = [...existing.rounds, ...(existing.round >= 1 && existing.round < view.round ? [{ round: existing.round, screens: existing.screens, changes: existing.changes }] : [])];
			const rounds = [...new Map([...kept, ...view.rounds].filter((r) => r.round < view.round).map((r) => [r.round, r])).values()].sort((a, b) => a.round - b.round).slice(-50);
			const comments = roundArrived(existing.comments, existing.round, view.round);
			used = comments.filter((c, i) => c.usedInRound !== existing.comments[i]?.usedInRound).length;
			// Screens marked "Not kept" are left out of the next round, whatever its manifest lists; the same round keeps its marks.
			const notKept = new Set(existing.screens.filter((screen) => screen.kept === false).map((screen) => screen.id));
			const screens = view.round > existing.round ? view.screens.filter((screen) => !notKept.has(screen.id)) : view.screens.map((screen) => (notKept.has(screen.id) ? { ...screen, kept: false } : screen));
			block = updateBlock(doc, existing.id, { title: view.title, dir: req.dir, round: view.round, screens, rounds, changes: view.changes, sources: view.sources, comments } as Partial<Block>, "file");
			if (!block) return { ok: false, error: "the block could not take this manifest" };
		} else {
			const w = DEFAULT_WIDTH.prototype;
			const spot = this.place(entry, w, 220 + Math.ceil(view.screens.length / 3) * 160);
			block = addBlock(doc, { type: "prototype", x: spot.x, y: spot.y, w, title: view.title, dir: req.dir, round: view.round, screens: view.screens, rounds: view.rounds, changes: view.changes, sources: view.sources, by: "Agent" }, "file");
		}
		let connected = 0;
		for (const { block: about } of targets) if (about && about.id !== block.id && about.type !== "container" && connectBlocks(doc, block.id, about.id, { by: "Agent" }, "file")) connected++;
		this.trackPrototypes(files);
		return { ok: true, blockId: block.id, existing: !!existing, round: view.round, screens: view.screens.length, used, connected, ...placed(block, measure) };
	}

	/**
	 * Prototype blocks follow their folder's manifest: a round written to `prototype.json` without `yard-canvas
	 * prototype` (by hand, or by an agent that forgot it) is brought onto the block, as that command would, and the
	 * comments sent for it become its history (`roundArrived`), so Refine no longer offers them. Only a manifest whose
	 * round is past the block's is acted on; one that cannot be taken is left for the command to explain. Runs with
	 * every look at the files, and when a turn ends (`followPrototypes`).
	 */
	private followManifests(entry: CanvasDoc): number {
		const files = this.filesDir(entry);
		let moved = 0;
		for (const block of readBlocks(entry.doc)) {
			if (block.type !== "prototype" || !block.dir) continue;
			const text = safeReadText(files, `${block.dir}/${PROTOTYPE_MANIFEST}`);
			if (text === null || text.length > 400_000) continue;
			const key = `manifest:${block.id}`;
			const digest = hash(text);
			if (entry.files.get(key) === digest) continue;
			entry.files.set(key, digest);
			const parsed = parseManifest(text);
			if (!parsed.ok || manifestView(parsed.manifest, block.dir).round <= block.round) continue;
			const result = this.prototype(entry, { op: "prototype", dir: block.dir, block: block.id, links: [] });
			if (result.ok) moved++;
			// Not ready (a picture still missing): looked at again once the folder changes.
			else entry.files.delete(key);
		}
		return moved;
	}

	/**
	 * After a turn: the prototype blocks of the workspace's open documents (its own and its canvases, and the project's canvas when the
	 * turn was a project's) catch up with their manifests now, not at the next look.
	 */
	followPrototypes(workspaceId: string, container: string | null): number {
		let moved = 0;
		for (const entry of this.docs.values()) {
			if (entry.ref.workspaceId !== workspaceId || (entry.ref.container && entry.ref.container !== container)) continue;
			moved += this.followManifests(entry);
		}
		return moved;
	}

	/** A history repo made before prototypes existed learns to track `prototypes/`. */
	private trackPrototypes(dir: string): void {
		const current = safeReadText(dir, ".git/info/exclude");
		if (current === null || current.split("\n").includes("!/prototypes")) return;
		try {
			safeWrite(dir, ".git/info/exclude", `${current.replace(/\n*$/, "")}\n!/prototypes\n`);
		} catch (err) {
			log.warn("prototype_track_failed", { error: String(err) });
		}
	}

	/**
	 * `yard-canvas spec <file.md> [--link <block>]…`: a spec block with that file's text, connected to the blocks it is
	 * about. A file in `canvas/` is the block's own file from then on (a note block that already shows it becomes the
	 * spec, in its place); the text of any other file is copied. Asked again for the same file, it only adds connectors.
	 */
	private spec(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "spec" }>): CanvasResult {
		const { doc, dir } = entry;
		const text = safeReadText(dir, req.source);
		if (text === null) return { ok: false, error: `${req.source} is not a file here` };
		if (text.length > 400_000) return { ok: false, error: `${req.source} is too large for a spec (400 KB at most)` };
		const blocks = readBlocks(doc);
		const targets = req.links.map((link) => ({ link, block: this.target(blocks, link) }));
		const missing = targets.filter((t) => !t.block).map((t) => t.link);
		if (missing.length) return { ok: false, error: `nothing on this canvas is ${missing.join(", ")} (a note written a moment ago appears within a few seconds)` };
		const own = NoteFile.safeParse(req.source).success;
		const shown = own ? blocks.find((b) => hasNoteText(b) && noteFilePath(b) === req.source) : undefined;
		const measure = this.measure(entry);
		const title = specSummary(text).title;
		let block: Block | null;
		let existing = false;
		if (shown?.type === "spec") {
			block = shown;
			existing = true;
		} else if (shown) {
			// The note the runner made of the file a moment ago: the same block, now a spec.
			const { h: _h, ...rest } = shown;
			block = Block.parse({ ...rest, type: "spec", w: DEFAULT_WIDTH.spec, title, file: req.source });
			doc.transact(() => blocksMap(doc).set(block!.id, block!), "file");
		} else {
			const w = DEFAULT_WIDTH.spec;
			const spot = this.place(entry, w, Math.min(NOTE_MAX_HEIGHT, noteHeightFor(text, w)));
			block = addBlock(doc, { type: "spec", x: spot.x, y: spot.y, w, title, ...(own ? { file: req.source } : {}), by: "Agent" }, "file");
			const rel = noteFilePath(block);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "file");
			if (own) {
				entry.files.set(rel, hash(text));
				entry.texts.set(rel, text);
			}
		}
		let connected = 0;
		for (const { block: about } of targets) if (about && about.id !== block.id && connectBlocks(doc, block.id, about.id, { by: "Agent" }, "file")) connected++;
		return { ok: true, blockId: block.id, existing, connected, ...placed(block, measure) };
	}

	/**
	 * `yard-canvas monitor <id>`: a block for one of the workspace's monitors (flow, cron monitor, insight board or
	 * environment), or the one already showing it. The id is not checked against the API (the runner cannot); a
	 * block whose monitor does not exist shows as missing in the app.
	 */
	private monitor(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "monitor" }>): CanvasResult {
		const { doc } = entry;
		const type = monitorBlockTypeOf(req.id);
		if (!type) return { ok: false, error: `${req.id} is not a monitor id` };
		const measure = this.measure(entry);
		const existing = readBlocks(doc).find((b) => b.type === type && isMonitorBlock(b) && monitorIdOf(b) === req.id);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measure) };
		const w = DEFAULT_WIDTH[type];
		const spot = this.place(entry, w, heightOf({ type, x: 0, y: 0, w } as Block));
		const ref = type === "environment" ? { environmentId: req.id } : { monitorId: req.id };
		const block = addBlock(doc, { type, x: spot.x, y: spot.y, w, title: req.title ?? "", ...ref, by: "Agent" } as Parameters<typeof addBlock>[1], "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measure) };
	}

	/**
	 * `yard-canvas goal <id>`: a block for one of the workspace's goals, or the one already showing it. As for a monitor,
	 * the id is not checked against the API; a block whose goal does not exist says so in the app.
	 */
	private goal(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "goal" }>): CanvasResult {
		const { doc } = entry;
		const measure = this.measure(entry);
		const existing = readBlocks(doc).find((b) => b.type === "goal" && b.goalId === req.id);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measure) };
		const w = DEFAULT_WIDTH.goal;
		const spot = this.place(entry, w, heightOf({ type: "goal", x: 0, y: 0, w } as Block));
		const block = addBlock(doc, { type: "goal", x: spot.x, y: spot.y, w, title: req.title ?? "", goalId: req.id, by: "Agent" }, "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measure) };
	}

	/**
	 * `yard-canvas tree <file>`: a tree block from a Markdown outline or JSON in this directory. Made again from the same
	 * file, it updates that block (its place, size and what was folded stay).
	 */
	private tree(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "tree" }>): CanvasResult {
		const { doc, dir } = entry;
		const text = safeReadText(dir, req.source);
		if (text === null) return { ok: false, error: `${req.source} is not a file here` };
		if (text.length > 1024 * 1024) return { ok: false, error: `${req.source} is too large for a tree (1 MB at most)` };
		let outline: Outline;
		try {
			outline = parseOutline(text, req.source);
		} catch (err) {
			return { ok: false, error: `${req.source} is not an outline: ${(err as Error).message}` };
		}
		if (!outline.nodes.length) return { ok: false, error: `${req.source} has no headings or list items to make nodes of` };
		const title = req.title ?? outline.title ?? req.source.split("/").pop()!.replace(/\.(md|json)$/i, "");
		const measure = this.measure(entry);
		const nodes = treeSize(outline.nodes);
		const existing = readBlocks(doc).find((b): b is BlockOf<"tree"> => b.type === "tree" && b.source === req.source);
		if (existing) {
			const next = updateBlock(doc, existing.id, { title, nodes: keepFolds(existing.nodes, outline.nodes) } as Partial<Block>, "file")!;
			return { ok: true, blockId: existing.id, existing: true, nodes, ...placed(next, measure) };
		}
		const w = DEFAULT_WIDTH.tree;
		const spot = this.place(entry, w, treeHeightFor(outline.nodes));
		const block = addBlock(doc, { type: "tree", x: spot.x, y: spot.y, w, title, nodes: outline.nodes, source: req.source, by: "Agent" }, "file");
		return { ok: true, blockId: block.id, existing: false, nodes, ...placed(block, measure) };
	}

	/** `yard-canvas move`: the block goes to `x`,`y`, or to the free place nearest it when that would cover another block. */
	private move(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "move" }>): CanvasResult {
		const { doc } = entry;
		const block = this.target(readBlocks(doc), req.target);
		if (!block || block.type === "container") return { ok: false, error: `nothing on this canvas is ${req.target}` };
		const measure = this.measure(entry);
		const self = new Set([block.id]);
		const box = { ...boxOf(block, measure), x: req.x, y: req.y };
		// Out of its group, onto the canvas: a block moved by place is one the agent wants seen there.
		if (block.parent) moveOutOfContext(doc, block.id, req.x, req.y, "file");
		const blocks = readBlocks(doc);
		const relocated = overlapsAny(box, blocks, MIN_GAP, measure, self);
		const spot = relocated ? nearestFreeSpot(blocks, box.w, box.h, box, { measure, without: self }) : { x: req.x, y: req.y };
		moveBlocks(doc, [{ id: block.id, ...spot }], "file");
		return { ok: true, blockId: block.id, ...placed(getBlock(doc, block.id)!, measure, relocated) };
	}

	/** `yard-canvas connect`: a connector between two blocks, with a label or none; connecting again changes the label. */
	private connect(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "connect" }>): CanvasResult {
		const blocks = readBlocks(entry.doc);
		const a = this.target(blocks, req.from);
		const b = this.target(blocks, req.to);
		const missing = [a ? null : req.from, b ? null : req.to].filter(Boolean);
		if (missing.length) return { ok: false, error: `nothing on this canvas is ${missing.join(", ")} (a note written a moment ago appears within a few seconds)` };
		if (a!.id === b!.id) return { ok: false, error: "a block cannot be connected to itself" };
		const edge = connectBlocks(entry.doc, a!.id, b!.id, { label: req.label, by: "Agent" }, "file");
		if (!edge) return { ok: false, error: "those blocks cannot be connected" };
		return { ok: true, blockId: a!.id, edgeId: edge.id };
	}

	/**
	 * `yard-canvas layout`: lays the canvas out once (every block on the canvas itself), and places what is added later
	 * the same way. `free` only stops placing new blocks by a layout. `tree` follows the connectors (out of `root`
	 * when given), or else the groups: each group's members come out beside it, joined to it by connectors.
	 */
	private layout(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "layout" }>): CanvasResult {
		const { doc } = entry;
		const measure = this.measure(entry);
		let root: string | undefined;
		if (req.root) {
			const found = this.target(readBlocks(doc), req.root);
			if (!found) return { ok: false, error: `nothing on this canvas is ${req.root}` };
			root = found.id;
		}
		let moved = 0;
		let connected = 0;
		doc.transact(() => {
			setLayout(doc, req.layout, "file");
			if (req.layout === "free") return;
			if (req.layout !== "tree") {
				const moves = arrange(readBlocks(doc), req.layout, measure);
				moveBlocks(doc, moves, "file");
				moved = moves.length;
				return;
			}
			const tree = arrangeTree(readBlocks(doc), readEdges(doc), { root, measure });
			// From the groups: the members come out onto the canvas to hang off their group.
			for (const link of tree.links) {
				const member = getBlock(doc, link.to);
				if (member?.parent) moveOutOfContext(doc, member.id, member.x, member.y, "file");
				if (connectBlocks(doc, link.from, link.to, { by: "Agent" }, "file")) connected++;
			}
			// Emptied groups shrink to a heading-sized frame: they are the branches' names now.
			for (const id of new Set(tree.links.map((l) => l.from))) {
				const group = getBlock(doc, id);
				if (group?.type === "context" && !readBlocks(doc).some((b) => b.parent === id)) updateBlock(doc, id, { w: 240, h: 130 } as Partial<Block>, "file");
			}
			const again = tree.links.length ? arrangeTree(readBlocks(doc), readEdges(doc), { root, measure }) : tree;
			moveBlocks(doc, again.moves, "file");
			moved = again.moves.length;
		}, "file");
		if (req.layout === "tree" && moved === 0) return { ok: false, error: root ? "nothing is connected to that block" : "no connectors and no groups to make a tree from: connect blocks first (yard-canvas connect), or group them" };
		return { ok: true, blockId: root ?? "", moved, ...(connected ? { connected } : {}), layout: req.layout };
	}

	/** The block a request names: by id, by its note's file, or by the file it shows. */
	private target(blocks: Block[], target: string): Block | undefined {
		return blocks.find((b) => b.id === target) ?? blocks.find((b) => (hasNoteText(b) ? noteFilePath(b) === target : (b.type === "image" || b.type === "file") && b.file === target));
	}

	/** `yard-canvas size`: a width, and a height or none (as tall as the content). */
	private size(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "size" }>): CanvasResult {
		const block = this.target(readBlocks(entry.doc), req.target);
		if (!block || block.type === "container" || block.type === "setup") return { ok: false, error: `nothing on this canvas is ${req.target}` };
		const clamped = clampSize(block.type, req.w, req.h ?? 0);
		const { h: _h, ...rest } = block;
		const sized = (req.h === undefined ? { ...rest, w: clamped.w } : { ...rest, w: clamped.w, h: clamped.h }) as Block;
		const measure = this.measure(entry);
		const box = boxOf(sized, measure);
		// At its new size it must not cover another block: it moves to the nearest free place, and nothing else does.
		const self = new Set([block.id]);
		const relocated = !sized.parent && overlapsAny(box, readBlocks(entry.doc), MIN_GAP, measure, self);
		const spot = relocated ? nearestFreeSpot(readBlocks(entry.doc), box.w, box.h, block, { measure, without: self }) : block;
		const next = { ...sized, x: spot.x, y: spot.y } as Block;
		entry.doc.transact(() => blocksMap(entry.doc).set(block.id, next), "file");
		return { ok: true, blockId: block.id, ...placed(next, measure, relocated) };
	}

	/** `yard-canvas group`: the blocks go into a new group with that title, or into an existing one. */
	private group(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "group" }>): CanvasResult {
		const { doc } = entry;
		const blocks = readBlocks(doc);
		const found = req.targets.map((t) => ({ t, block: this.target(blocks, t) }));
		const missing = found.filter((f) => !f.block).map((f) => f.t);
		// New notes appear on the next look at the files: the agent is told to try again in a moment.
		if (missing.length) return { ok: false, error: `nothing on this canvas is ${missing.join(", ")} (a note written a moment ago appears within a few seconds)` };
		const ids = [...new Set(found.map((f) => f.block!.id))];
		if (req.into) {
			const into = getBlock(doc, req.into);
			if (into?.type !== "context") return { ok: false, error: `${req.into} is not a group` };
			const moved = moveIntoContext(doc, ids, into.id, "file");
			if (into.title !== req.title) doc.transact(() => blocksMap(doc).set(into.id, { ...into, title: req.title }), "file");
			return { ok: true, blockId: into.id, moved, ...placed(into, this.measure(entry)) };
		}
		// The group takes the place nearest its members' corner that covers nothing; the members leave the canvas, so take no room.
		const members = ids.flatMap((id) => getBlock(doc, id) ?? []).filter((b) => isGroupable(b) && !b.parent);
		if (members.length === 0) return { ok: false, error: "none of those can go into a group (they are already in one, or are groups themselves)" };
		const size = groupSize(members.length);
		const corner = { x: Math.min(...members.map((b) => b.x)), y: Math.min(...members.map((b) => b.y)) };
		const measure = this.measure(entry);
		const spot = nearestFreeSpot(blocks, size.w, size.h, corner, { measure, without: new Set(members.map((b) => b.id)) });
		const group = groupBlocks(doc, ids, { title: req.title, by: "Agent", x: spot.x, y: spot.y }, "file");
		if (!group) return { ok: false, error: "none of those can go into a group (they are already in one, or are groups themselves)" };
		return { ok: true, blockId: group.id, moved: readBlocks(doc).filter((b) => b.parent === group.id).length, ...placed(group, measure, spot.x !== corner.x || spot.y !== corner.y) };
	}

	/**
	 * In the workspace the excerpt hangs off the repository's block (`repos/<repo>`). A project's canvas has no repo
	 * blocks: there it names its repository, a checkout in the project directory (`<repo>/`, with its `.git`).
	 */
	private extract(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "extract" }>): CanvasResult {
		const { doc, dir } = entry;
		const project = !!entry.ref.container;
		const { repo: slug, path } = req;
		const from = req.from;
		const to = from === undefined ? undefined : (req.to ?? from);
		const blocks = readBlocks(doc);
		const measure = this.measure(entry);
		if (project) {
			if (!isRepoSlug(slug) || !safeList(dir, slug).includes(".git")) return { ok: false, error: `no repository ${slug} in this project` };
			if (safeRead(dir, `${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
			const same = blocks.find((b) => b.type === "code" && !b.repoBlockId && b.repo === slug && b.path === path && b.from === from && b.to === to);
			if (same) return { ok: true, blockId: same.id, existing: true, ...placed(same, measure) };
			const spot = this.place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to));
			const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: "", repo: slug, path, from, to, by: "Agent" }, "file");
			return { ok: true, blockId: block.id, existing: false, ...placed(block, measure) };
		}
		const repo = blocks.find((b) => b.type === "repo" && b.slug === slug);
		if (entry.ref.sheet && repo?.type !== "repo") {
			// A sheet other than the first usually has no repo blocks: the excerpt names its repository under `repos/` itself.
			if (!isRepoSlug(slug) || safeRead(entry.workspaceDir, `repos/${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
			const same = blocks.find((b) => b.type === "code" && !b.repoBlockId && b.repo === slug && b.path === path && b.from === from && b.to === to);
			if (same) return { ok: true, blockId: same.id, existing: true, ...placed(same, measure) };
			const spot = this.place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to));
			const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: "", repo: slug, path, from, to, by: "Agent" }, "file");
			return { ok: true, blockId: block.id, existing: false, ...placed(block, measure) };
		}
		if (repo?.type !== "repo") return { ok: false, error: `no repository block for ${slug} on the canvas` };
		if (safeRead(entry.workspaceDir, `repos/${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
		const existing = blocks.find((b) => b.type === "code" && b.repoBlockId === repo.id && b.path === path && b.from === from && b.to === to);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measure) };
		const layout = readSettings(doc).layout;
		const spot = layout === "free" ? spotBeside(blocks, repo, DEFAULT_WIDTH.code, codeHeightFor(from, to), measure) : this.place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to), { x: repo.x + repo.w + 40, y: repo.y });
		const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: repo.id, repoId: repo.repoId, path, from, to, by: "Agent" }, "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measure) };
	}

	/** Moves a canvas into docs, once (see `migrate-docs.ts`). `ref` is the document that keeps the docs, the first of `tabs`. */
	async migrateDocs(ref: DocRef, tabs: readonly { sheet: string | null; title: string }[]): Promise<number> {
		const home = await this.open(ref);
		if (isMigrated(home.doc)) return 0;
		const sources: TabSource[] = [];
		for (const [index, tab] of tabs.entries()) {
			const entry = index === 0 ? home : await this.open({ workspaceId: ref.workspaceId, container: null, sheet: tab.sheet });
			sources.push({ sheet: tab.sheet, title: tab.title, doc: entry.doc, docId: entry.id });
		}
		const made = migrateTabsToDocs(home.doc, sources, "migrate").length;
		if (made) log.info("docs_migrated", { doc: home.id, docs: made });
		return made;
	}

	/** Checks the files right now instead of waiting for the next poll (after an agent turn, say). */
	async rescan(ref: DocRef): Promise<void> {
		const entry = await this.open(ref);
		if (entry.materializeTimer) {
			clearTimeout(entry.materializeTimer);
			entry.materializeTimer = null;
			this.materialize(entry);
		}
		await this.pollFiles(entry);
	}

	async state(ref: DocRef): Promise<{ state: string; fresh: boolean }> {
		const entry = await this.open(ref);
		return { state: b64(Y.encodeStateAsUpdate(entry.doc)), fresh: entry.fresh };
	}

	async apply(ref: DocRef, update: string, author?: GitAuthor): Promise<void> {
		const entry = await this.open(ref);
		if (author) entry.lastAuthor = author;
		Y.applyUpdate(entry.doc, Buffer.from(update, "base64"), "api");
	}

	/** Replaces the document wholesale with the API's replica. */
	async adopt(ref: DocRef, state: string): Promise<void> {
		const old = await this.open(ref);
		this.close(old);
		const entry = new CanvasDoc(old.ref, old.account, old.dir);
		Y.applyUpdate(entry.doc, Buffer.from(state, "base64"), "load");
		for (const [k, v] of old.metas) entry.metas.set(k, v);
		for (const [k, v] of old.files) entry.files.set(k, v);
		for (const [k, v] of old.texts) entry.texts.set(k, v);
		entry.dirty = old.dirty;
		this.attach(entry);
		this.docs.set(this.key(ref), entry);
		this.materialize(entry);
	}

	private flush(entry: CanvasDoc): void {
		if (entry.materializeTimer) clearTimeout(entry.materializeTimer);
		entry.materializeTimer = null;
		this.materialize(entry);
	}

	/** Writes pending changes and commits them. */
	async save(ref: DocRef, message: string | undefined, author: GitAuthor): Promise<string | null> {
		const entry = await this.open(ref);
		const run = entry.busy.then(async () => {
			this.flush(entry);
			if (this.docs.get(this.key(entry.ref)) !== entry) throw new RpcError("not_found", "root does not exist");
			if (entry.autosaveTimer) clearTimeout(entry.autosaveTimer);
			entry.autosaveTimer = null;
			const count = entry.dirty.length;
			const text = message?.trim() || (count ? (message === undefined ? `Autosave · ${count} change${count === 1 ? "" : "s"}` : entry.dirty.join(", ")) : "Save");
			const sha = await this.deps.commit(entry.ref, entry.dir, text.slice(0, 200), author);
			entry.dirty = [];
			this.deps.emitDirty(entry.ref, [], readBlocks(entry.doc).filter((b) => b.type !== "container").length);
			if (sha) this.deps.emitHistory(entry.ref, sha);
			return sha;
		});
		entry.busy = run.catch(() => {});
		return run;
	}

	/** Puts the canvas back to how it was at `sha`, as one new commit, and updates the live document to match. */
	async restore(ref: DocRef, sha: string, author: GitAuthor): Promise<string> {
		const entry = await this.open(ref);
		const run = entry.busy.then(async () => {
			this.flush(entry);
			if (entry.dirty.length) await this.deps.commit(entry.ref, entry.dir, `Autosave · ${entry.dirty.length} change${entry.dirty.length === 1 ? "" : "s"}`, author);
			const head = await this.deps.restore(entry.ref, entry.dir, sha, author);
			// The files now say something else; make the document agree, as ordinary edits everyone receives.
			this.reconcileFromFiles(entry, "file");
			entry.metas.clear();
			this.snapshotBaseline(entry);
			if (entry.materializeTimer) clearTimeout(entry.materializeTimer);
			entry.materializeTimer = null;
			// Nothing differs from the files now; this refreshes the saved state and the offline snapshot.
			this.materialize(entry);
			entry.dirty = [];
			this.deps.emitDirty(entry.ref, [], readBlocks(entry.doc).filter((b) => b.type !== "container").length);
			this.deps.emitHistory(entry.ref, head);
			this.deps.touched(entry.account);
			return head;
		});
		entry.busy = run.catch(() => {});
		return run;
	}

	async status(ref: DocRef): Promise<{ head: string | null; dirty: string[] }> {
		const entry = await this.open(ref);
		return { head: await this.deps.head(entry.ref, entry.dir), dirty: entry.dirty };
	}

	private close(entry: CanvasDoc): void {
		if (entry.materializeTimer) clearTimeout(entry.materializeTimer);
		if (entry.autosaveTimer) clearTimeout(entry.autosaveTimer);
		if (entry.pollTimer) clearInterval(entry.pollTimer);
		entry.doc.destroy();
	}

	/** Writes out and forgets one document (its container is being removed). */
	async closeDoc(ref: DocRef): Promise<void> {
		const entry = this.docs.get(this.key(ref));
		if (!entry) return;
		try {
			this.flush(entry);
		} catch {
			// Best effort: the container is going away.
		}
		this.close(entry);
		this.docs.delete(this.key(ref));
	}

	/** Writes out and forgets one sheet's document; it is being archived. Unlike `closeDoc` it waits for a write in progress. */
	async closeSheet(workspaceId: string, sheet: string): Promise<void> {
		const ref = this.ref({ workspaceId, container: null, sheet });
		const entry = this.docs.get(this.key(ref)) ?? (await this.loading.get(this.key(ref)));
		if (!entry) return;
		await entry.busy.catch(() => {});
		await this.closeDoc(ref);
	}

	/** Writes out and forgets every document of a workspace (it is being archived or removed). */
	async closeWorkspace(workspaceId: string): Promise<void> {
		for (const [key, entry] of [...this.docs]) {
			if (entry.ref.workspaceId !== workspaceId) continue;
			try {
				this.flush(entry);
			} catch {
				// Best effort: the workspace is going away.
			}
			this.close(entry);
			this.docs.delete(key);
		}
	}

	stop(): void {
		for (const entry of this.docs.values()) {
			try {
				if (entry.materializeTimer) this.flush(entry);
			} catch (err) {
				log.warn("doc_flush_failed", { doc: entry.id, error: String(err) });
			}
			this.close(entry);
		}
		this.docs.clear();
	}
}

/** Every embed line (`[[block:<id>]](label)`, alone or in a Cards fence) relabelled with its block's current title. */
function labelEmbeds(markdown: string, titles: ReadonlyMap<string, string>): string {
	return markdown.replace(/^\[\[block:([A-Za-z0-9_-]{1,64})\]\]\((.*)\)$/gm, (line, id: string) => {
		const title = titles.get(id);
		return title === undefined ? line : (writeReference({ kind: "block", target: id, title }) ?? line);
	});
}

/** How many connectors an `edges.json` as last written (or read) holds. */
function countEdges(text: string | undefined): number {
	try {
		const parsed: unknown = JSON.parse(text ?? "[]");
		return Array.isArray(parsed) ? parsed.length : 0;
	} catch {
		return 0;
	}
}

/** A block's content with position and size left out, for telling a move from an edit. */
function withoutGeometry(block: Block): string {
	const { x: _x, y: _y, w: _w, h: _h, ...rest } = block;
	return JSON.stringify(rest);
}

function describe(block: Block): string {
	switch (block.type) {
		case "note":
			return block.title || "note";
		case "code":
			return block.path.split("/").pop() ?? "file";
		case "setup":
			return "setup";
		case "chatlog":
			return "chat log";
		case "mirror":
			return "block shown from another sheet";
		case "tree":
			return `tree ${block.title || block.nodes[0]?.title || ""}`.trim();
		case "flow":
		case "cron":
		case "insight":
			return `${block.type === "cron" ? "cron monitor" : block.type === "insight" ? "insight board" : "flow"} ${block.title || block.monitorId}`;
		case "environment":
			return `environment ${block.title || block.environmentId}`;
		case "goal":
			return `goal ${block.title || block.goalId}`;
		default:
			return block.title || block.type;
	}
}
