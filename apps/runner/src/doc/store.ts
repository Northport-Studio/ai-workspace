import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Block, blocksMap, CanvasSettings, type CanvasSnapshot, deleteDoc, Edge, edgesMap, hasNoteText, type MeasureBlock, nearestFreeSpot, NOTE_MAX_HEIGHT, NoteFile, noteFilePath, noteFragmentName, noteHeightFor, noteSizeFor, overlapsAny, readBlocks, readEdges, readSettings, settingsMap, SPEC_FRAGMENT, specSummary } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import { newId, PROGRESS_FILE, parseProgressFile, readReport, REPORT_FILE } from "@yard/shared";
import { merge3 } from "@yard/shared/merge";
import type { DocRef, GitAuthor } from "@yard/shared/protocol";
import * as Y from "yjs";
import { layoutVersion } from "../fs/layout.ts";
import { safeList, safeMkdir, safeRead, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import { CANVAS_REQUEST_DIR } from "./canvas-requests.ts";
import { CanvasRequests } from "./canvas-ops.ts";
import { b64, CanvasDoc, countEdges, describe, type DocStoreDeps, EDGES_FILE, edgesFileOf, filesDir, hash, measure, META_DIR, metaDirOf, place, safeJson, SETTINGS_FILE, settingsFileOf, snapshotFileOf, stateFileOf, withoutGeometry } from "./canvas-doc.ts";
import { type DocWriter, materializeDocs, moveFiledFiles, pollDocs, reconcileDocs } from "./docs-sync.ts";
import { bundleOfDocFile, DOC_BUNDLES_DIR, DOC_PAGE, DOCS_DIR, DOCS_INDEX, parseDocIndex } from "./docs-files.ts";
import { isMigrated, migrateTabsToDocs, type TabSource } from "../migrate/docs-to-ydoc.ts";
import { LiveDocStore } from "./live-store.ts";
import { DirWatch, type WatchTarget } from "./watch.ts";

export { CanvasDoc, type DocStoreDeps } from "./canvas-doc.ts";

const MATERIALIZE_MS = 1_500;
const AUTOSAVE_MS = 20_000;
/** After a change on disk, how long to wait for the writer to finish before looking. */
const SETTLE_MS = 100;
/** A look at the files of every open canvas however quiet the watches are: for a change they cannot report. */
const RESCAN_MS = 30_000;
/** How often to look when a watch could not be made: the file polling the watches replaced. */
const POLL_MS = 1_500;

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
	private readonly requests: CanvasRequests;
	private readonly writer: DocWriter = { write: (entry, rel, content) => this.write(entry, rel, content), put: (entry, rel, content) => this.put(entry, rel, content) };

	/** The docs' and extra canvases' own documents (refs with `live`), whose pages are mirrored into these. */
	readonly live: LiveDocStore;

	constructor(private readonly deps: DocStoreDeps) {
		this.requests = new CanvasRequests(deps);
		this.live = new LiveDocStore(deps, { open: (ref) => this.open(ref), current: (ref) => this.docs.get(this.key(this.ref(ref))) });
	}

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
		for (const d of ["canvas", ".yard", META_DIR, metaDirOf(dir), dirname(stateFileOf(dir))]) this.deps.chown(safeMkdir(dir, d), account);

		const saved = safeRead(dir, stateFileOf(dir), 256 * 1024 * 1024);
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
		this.live.rebind(entry, "home");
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
		entry.watch = new DirWatch((name) => {
			// The offline snapshot is rewritten with every write-out: our own write, nothing to look at.
			if (name !== "snapshot.json") this.nudge(entry);
		});
		this.syncWatch(entry);
		this.startRescan(entry);
		// What changed while the document was closed (a note dropped into canvas/, a doc, a request) fires no watch: look once now.
		this.nudge(entry);
	}

	/** The slow look at the files; as often as the old polling when a watch could not be made. */
	private startRescan(entry: CanvasDoc): void {
		if (entry.rescanTimer) clearInterval(entry.rescanTimer);
		const every = entry.watch?.failed ? POLL_MS : (this.deps.timings?.rescanMs ?? RESCAN_MS);
		entry.rescanTimer = setInterval(() => this.look(entry), every);
	}

	/** A watch saw a change: look at the files once it settled. */
	private nudge(entry: CanvasDoc): void {
		if (entry.lookTimer) return;
		entry.lookTimer = setTimeout(() => {
			entry.lookTimer = null;
			this.look(entry);
		}, this.deps.timings?.settleMs ?? SETTLE_MS);
	}

	private look(entry: CanvasDoc): void {
		entry.busy = entry.busy.then(() => this.pollFiles(entry)).catch((err) => log.warn("doc_poll_failed", { doc: entry.id, error: String(err) }));
	}

	/** Watches what the next look reads: the notes' directories, the docs, the box's requests, the prototypes' folders. */
	private syncWatch(entry: CanvasDoc): void {
		if (!entry.watch) return;
		const { dir } = entry;
		const rels = new Set<string>(["canvas", CANVAS_REQUEST_DIR]);
		// A project's spec.md is at its top, and its progress and report files in `.yard`.
		if (entry.ref.container) rels.add(".").add(".yard");
		else if (layoutVersion(dir) === 2) {
			// Layout v2: each doc's page is in its own bundle folder.
			rels.add(DOC_BUNDLES_DIR);
			for (const { file } of parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? []) {
				const bundle = bundleOfDocFile(file);
				if (bundle) rels.add(bundle);
			}
			// A bundle made a moment ago whose page is still to be written.
			for (const name of safeList(dir, DOC_BUNDLES_DIR)) if (bundleOfDocFile(`${DOC_BUNDLES_DIR}/${name}/${DOC_PAGE}`)) rels.add(`${DOC_BUNDLES_DIR}/${name}`);
		} else rels.add(DOCS_DIR);
		const blocks = readBlocks(entry.doc);
		for (const block of blocks) if (hasNoteText(block)) rels.add(dirname(noteFilePath(block)));
		const targets: WatchTarget[] = [...rels].map((rel) => ({ root: dir, rel }));
		const files = filesDir(this.deps, entry);
		for (const block of blocks) if (block.type === "prototype" && block.dir) targets.push({ root: files, rel: block.dir });
		const failed = entry.watch.failed;
		entry.watch.sync(targets);
		if (entry.watch.failed && !failed) {
			log.warn("doc_watch_failed", { doc: entry.id });
			this.startRescan(entry);
		}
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
			// A look that waited for this write: taken now, a watch may not fire again.
			if (entry.lookMissed) {
				entry.lookMissed = false;
				this.nudge(entry);
			}
		}, this.deps.timings?.materializeMs ?? MATERIALIZE_MS);
	}

	/** Reads block metadata and markdown from disk into the document, changing only what differs. */
	private reconcileFromFiles(entry: CanvasDoc, origin: string): void {
		const { doc, dir } = entry;
		const onDisk = new Map<string, Block>();
		const metaDir = metaDirOf(dir);
		for (const name of safeList(dir, metaDir)) {
			if (!name.endsWith(".json")) continue;
			try {
				const parsed = Block.safeParse(JSON.parse(safeReadText(dir, `${metaDir}/${name}`) ?? ""));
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
		if (!entry.ref.container) reconcileDocs(entry, origin);
	}

	/**
	 * Connectors and settings as their files say, when the files are there (an agent or `git restore` may have changed
	 * them): the files win, as block metadata does. A canvas without the files keeps what its document holds.
	 */
	private reconcileEdges(entry: CanvasDoc, origin: string): void {
		const { doc, dir } = entry;
		const edgesText = safeReadText(dir, edgesFileOf(dir));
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
		const settingsText = safeReadText(dir, settingsFileOf(dir));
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
			if (!this.put(entry, `${metaDirOf(entry.dir)}/${block.id}.json`, `${JSON.stringify(current, null, 2)}\n`)) continue;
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
			safeRemove(entry.dir, `${metaDirOf(entry.dir)}/${id}.json`);
			if (hasNoteText(gone)) {
				safeRemove(entry.dir, noteFilePath(gone));
				entry.files.delete(noteFilePath(gone));
			}
			entry.metas.delete(id);
			changes.push(`Deleted ${describe(gone)}`);
		}
		if (moved) changes.push(`Moved ${moved} block${moved === 1 ? "" : "s"}`);
		if (!entry.ref.container) {
			changes.push(...materializeDocs(this.writer, entry));
			moveFiledFiles(this.deps, entry);
		}

		// Connectors and settings: one file each, written only when they changed (and not at all for a canvas that never had any).
		const edges = readEdges(doc).sort((a, b) => a.id.localeCompare(b.id));
		const edgesText = `${JSON.stringify(edges, null, 2)}\n`;
		const hadEdges = entry.metas.get(EDGES_FILE);
		if ((edges.length || hadEdges !== undefined) && hadEdges !== edgesText && this.put(entry, edgesFileOf(entry.dir), edgesText)) {
			const before = countEdges(hadEdges);
			entry.metas.set(EDGES_FILE, edgesText);
			if (edges.length > before) changes.push(`Connected ${edges.length - before} pair${edges.length - before === 1 ? "" : "s"} of blocks`);
			else if (edges.length < before) changes.push(`Removed ${before - edges.length} connector${before - edges.length === 1 ? "" : "s"}`);
			else changes.push("Edited connectors");
		}
		const settings = settingsMap(doc).size ? readSettings(doc) : null;
		const settingsText = settings ? `${JSON.stringify(settings, null, 2)}\n` : null;
		const settingsBefore = entry.metas.get(SETTINGS_FILE);
		if (settingsText && settingsBefore !== settingsText && this.put(entry, settingsFileOf(entry.dir), settingsText)) {
			entry.metas.set(SETTINGS_FILE, settingsText);
			// Which setting it was: the layout, or the filing rules.
			const was = CanvasSettings.safeParse(safeJson(settingsBefore)).data ?? null;
			if (!was || was.layout !== settings!.layout) changes.push(`Set the layout to ${settings!.layout}`);
			else if (was.filingRules !== settings!.filingRules) changes.push("Edited the filing rules");
		}

		let spec: string | null = null;
		if (entry.ref.container) {
			spec = this.mergeFromDisk(entry, "spec.md", SPEC_FRAGMENT, null);
			if (this.write(entry, "spec.md", spec)) changes.push("Edited spec.md");
		}

		this.put(entry, stateFileOf(entry.dir), Y.encodeStateAsUpdate(doc));
		const snapshot: CanvasSnapshot = {
			version: 1,
			docId: entry.id,
			updatedAt: new Date().toISOString(),
			blocks: titled,
			notes: Object.fromEntries(readBlocks(doc).filter(hasNoteText).map((b) => [b.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))])),
			spec,
		};
		this.put(entry, snapshotFileOf(entry.dir), JSON.stringify(snapshot));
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
	 * written or read, while the document has edits that are not written yet (a look waits for a pending write,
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
		// Nobody typed since the last write: the file simply changed, which a look takes in as it is.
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
		// Our own write is pending: look again once it is out.
		if (entry.materializeTimer) {
			entry.lookMissed = true;
			return;
		}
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
		for (const name of safeList(dir, "canvas")) {
			const rel = `canvas/${name}`;
			// Only names a note may point at (see `NoteFile` in the canvas model); anything else is left alone.
			if (!NoteFile.safeParse(rel).success || known.has(rel)) continue;
			const text = safeReadText(dir, rel);
			if (text === null) continue;
			const id = newId("blk");
			// Sized for what it holds: a write-up with pictures opens wide, not as a narrow column.
			const size = noteSizeFor(text);
			const spot = place(entry, size.w, size.h ?? noteHeightFor(text, size.w));
			doc.transact(() => {
				blocksMap(doc).set(id, Block.parse({ id, type: "note", x: spot.x, y: spot.y, ...size, title: titleFromMarkdown(text, ""), file: rel, by: "Agent", createdAt: new Date().toISOString() }));
			}, "file");
			entry.files.set(rel, hash(text));
			entry.texts.set(rel, text);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(id)), text, "file");
		}

		if (!entry.ref.container) pollDocs(entry);
		this.requests.apply(entry);
		this.requests.followManifests(entry);

		const specText = entry.ref.container ? safeReadText(dir, "spec.md") : null;
		if (specText !== null && entry.files.get("spec.md") !== hash(specText)) {
			entry.files.set("spec.md", hash(specText));
			entry.texts.set("spec.md", specText);
			applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), specText, "file");
		}

		if (entry.ref.container) {
			this.pollProgress(entry);
			this.pollReport(entry);
		}
		// Blocks and folders come and go: watch what the next look reads.
		this.syncWatch(entry);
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
		const measured: MeasureBlock = measure(entry);
		const self = new Set([block.id]);
		const old = { x: block.x, y: block.y, w: block.w, h: was };
		const newly = blocks.filter((b) => !b.parent && b.id !== block.id && !overlapsAny(old, [b], 0, measured) && overlapsAny({ ...old, h: now }, [b], 0, measured));
		if (newly.length === 0) return;
		// Past the height a note opens at by itself it scrolls, as a long note an agent writes does from the start.
		const h = now > NOTE_MAX_HEIGHT ? NOTE_MAX_HEIGHT : undefined;
		const spot = overlapsAny({ ...old, h: h ?? now }, newly, 0, measured) ? nearestFreeSpot(blocks, block.w, h ?? now, block, { measure: measured, without: self }) : block;
		entry.doc.transact(() => blocksMap(entry.doc).set(block.id, { ...block, x: spot.x, y: spot.y, ...(h ? { h } : {}) } as Block), "file");
	}

	/**
	 * After a turn: the prototype blocks of the workspace's open documents (its own and its canvases, and the project's canvas when the
	 * turn was a project's) catch up with their manifests now, not at the next look.
	 */
	followPrototypes(workspaceId: string, container: string | null): number {
		let moved = 0;
		for (const entry of this.docs.values()) {
			if (entry.ref.workspaceId !== workspaceId || (entry.ref.container && entry.ref.container !== container)) continue;
			moved += this.requests.followManifests(entry);
		}
		return moved;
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

	/**
	 * A doc put in the Trash: its files are written out, `move` takes its folder away, and the doc leaves the document.
	 * Moved back, the folder is taken in again as the same doc (`pollDocs`), so `rescan` is all a restore needs.
	 */
	async trashDoc<T>(ref: DocRef, bundle: string, move: () => T): Promise<T> {
		await this.rescan(ref);
		const entry = await this.open(ref);
		this.materialize(entry);
		const listed = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null)?.find((e) => bundleOfDocFile(e.file) === bundle);
		const out = move();
		if (listed) {
			deleteDoc(entry.doc, listed.id, "file");
			this.materialize(entry);
		}
		return out;
	}

	/** Checks the files right now instead of waiting for a watch or the next rescan (after an agent turn, say). */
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
		if (ref.live) return this.live.state(ref);
		const entry = await this.open(ref);
		return { state: b64(Y.encodeStateAsUpdate(entry.doc)), fresh: entry.fresh };
	}

	async apply(ref: DocRef, update: string, author?: GitAuthor): Promise<void> {
		if (ref.live) return this.live.apply(ref, update);
		const entry = await this.open(ref);
		if (author) entry.lastAuthor = author;
		Y.applyUpdate(entry.doc, Buffer.from(update, "base64"), "api");
	}

	/** Replaces the document wholesale with the API's replica. */
	async adopt(ref: DocRef, state: string): Promise<void> {
		if (ref.live) return this.live.adopt(ref, state);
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
		this.live.rebind(entry, "live");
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
		if (entry.rescanTimer) clearInterval(entry.rescanTimer);
		if (entry.lookTimer) clearTimeout(entry.lookTimer);
		entry.watch?.close();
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
		// First: they write their last edits into the documents below.
		await this.live.closeWorkspace(workspaceId);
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
		this.live.stop();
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
