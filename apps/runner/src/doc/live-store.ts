/**
 * The live documents (plan A26, A48): a doc's page in a Yjs document of its own (`ydoc:<ws>:<doc>`) and an extra
 * canvas (`ycanvas:<ws>:<bundle>`), each on its own realtime channel. The API's replica loads and feeds them with the
 * ordinary `doc.load` / `doc.apply` / `doc.adopt`, the ref naming them with `live`; `DocStore` hands those here.
 *
 * Their state is runtime state of the workspace home, out of git: `<runtime>/docs/ydoc/<doc>.ybin` and
 * `<runtime>/docs/ycanvas/<bundle, escaped>.ybin` (`.yard/runtime/docs/…` on layout v2, `.yard/docs/…` on v1).
 *
 * A doc's live document is where its page is edited now, but the workspace document (or the sheet's, for a doc of a
 * sheet) keeps its copy of the page, mirrored both ways: what is typed in the live document reaches the page there
 * (and so the doc's file, `docs-sync.ts`), and an edit of the file (an agent, a terminal) or of the old page reaches
 * the live document. Only what differs is changed either way, so open editors keep their cursors. When both changed
 * before the mirror ran, the live document wins.
 *
 * An extra canvas has no other copy: its blocks, connectors and settings are written to `<bundle>/canvas.json` for
 * people and agents to read. Edits of that file are not read back (yet).
 */
import { dirname } from "node:path";
import { getDoc, pageFragment, readBlocks, readDocs, readEdges, readSettings } from "@yard/shared/canvas";
import { applyNodeToFragment, clearAgentMark, copyFragment, docsInYdoc, fragmentToNode, isLiveCanvasBundle, markAgentEditing, ydocMeta, ydocPage, type LiveDocKind } from "@yard/shared/doc";
import type { DocRef, WorkspaceAccount } from "@yard/shared/protocol";
import * as Y from "yjs";
import { layoutVersion, runtimePath } from "../fs/layout.ts";
import { statPath } from "../fs/ops.ts";
import { safeMkdir, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { migrateDocsToYdoc } from "../migrate/docs-to-ydoc.ts";
import { RpcError } from "../rpc.ts";
import { b64, type CanvasDoc, type DocStoreDeps } from "./canvas-doc.ts";
import { bundleOfDocFile, DOCS_INDEX, docFiles, parseDocIndex } from "./docs-files.ts";

/** The origin of a mirrored change: the other side does not mirror it back. */
export const MIRROR = "mirror";
const MIRROR_MS = 300;
const SAVE_MS = 1_000;
const SNAPSHOT_MS = 1_500;
const MAX_STATE = 256 * 1024 * 1024;
/** What an extra canvas is written to, in its bundle. */
export const CANVAS_SNAPSHOT = "canvas.json";

export type LiveRef = DocRef & { live: { kind: LiveDocKind; id: string } };

/** Where a live document's state is kept, relative to the workspace home. */
export const liveStateFile = (home: string, kind: LiveDocKind, id: string): string => runtimePath(home, "docs", kind, `${kind === "ydoc" ? id : encodeURIComponent(id)}.ybin`);

interface LiveEntry {
	ref: LiveRef;
	kind: LiveDocKind;
	id: string;
	doc: Y.Doc;
	account: WorkspaceAccount;
	/** The workspace home. */
	dir: string;
	file: string;
	fresh: boolean;
	/** A doc's: the document keeping its other copy of the page, and the watch on that page. */
	homeRef: DocRef | null;
	home: CanvasDoc | null;
	unbind: (() => void) | null;
	liveChanged: boolean;
	homeChanged: boolean;
	mirrorTimer: ReturnType<typeof setTimeout> | null;
	saveTimer: ReturnType<typeof setTimeout> | null;
	snapshotTimer: ReturnType<typeof setTimeout> | null;
}

export interface LiveHomes {
	/** A canvas document of the workspace (its home's, or a sheet's), opened by `DocStore`. */
	open(ref: DocRef): Promise<CanvasDoc>;
	/** The open one, when it is. */
	current(ref: DocRef): CanvasDoc | undefined;
}

export class LiveDocStore {
	private readonly docs = new Map<string, LiveEntry>();
	private readonly loading = new Map<string, Promise<LiveEntry>>();

	constructor(
		private readonly deps: DocStoreDeps,
		private readonly homes: LiveHomes,
	) {}

	private key(ref: LiveRef): string {
		return `${ref.workspaceId}:${ref.live.kind}:${ref.live.id}`;
	}

	/** Only the identifying fields; a doc of a sheet keeps the sheet (where its other copy is). */
	private ref(ref: DocRef): LiveRef {
		if (!ref.live) throw new RpcError("invalid_params", "not a live document");
		return { workspaceId: ref.workspaceId, container: null, sheet: ref.live.kind === "ydoc" ? (ref.sheet ?? null) : null, live: { kind: ref.live.kind, id: ref.live.id } };
	}

	open(input: DocRef): Promise<LiveEntry> {
		const ref = this.ref(input);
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

	private async load(ref: LiveRef): Promise<LiveEntry> {
		const workspace: DocRef = { workspaceId: ref.workspaceId, container: null, sheet: null };
		const { account, dir } = this.deps.dirFor(workspace);
		const { kind, id } = ref.live;
		let home: CanvasDoc | null = null;
		if (kind === "ydoc") {
			const ws = await this.homes.open(workspace);
			if (!docsInYdoc(ws.doc)) {
				// A doc opened in a workspace whose docs were not moved yet (a new project, a doc just made): the move is
				// lossless, so it happens now, for all of them. Not after a rollback: then only the next move does it.
				const settings = readSettings(ws.doc);
				if (settings.docsRolledBack) throw new RpcError("not_migrated", "The workspace's docs were moved back out of documents of their own.");
				// A workspace whose tabs were never moved into docs keeps them for that move: only this doc opens live.
				if ((settings.docsVersion ?? 0) >= 1) {
					const moved = await this.migrate(ref.workspaceId, {});
					log.info("docs_moved_to_live", { workspaceId: ref.workspaceId, docs: moved.docs.filter((d) => d.action === "copy").length });
				}
			}
			home = ref.sheet ? await this.homes.open({ ...workspace, sheet: ref.sheet }) : ws;
			if (!getDoc(home.doc, id)) throw new RpcError("not_found", "doc does not exist");
		} else if (!isLiveCanvasBundle(id) || statPath(dir, id)?.dir !== true) {
			throw new RpcError("not_found", "canvas does not exist");
		}
		const file = liveStateFile(dir, kind, id);
		const entry: LiveEntry = { ref, kind, id, doc: new Y.Doc(), account, dir, file, fresh: false, homeRef: home ? { workspaceId: ref.workspaceId, container: null, sheet: ref.sheet } : null, home: null, unbind: null, liveChanged: false, homeChanged: false, mirrorTimer: null, saveTimer: null, snapshotTimer: null };
		const saved = safeRead(dir, file, MAX_STATE);
		if (saved) {
			try {
				Y.applyUpdate(entry.doc, saved, "load");
			} catch (err) {
				log.warn("live_doc_state_unreadable", { doc: this.key(ref), error: String(err) });
			}
		}
		if (!saved) entry.fresh = true;
		// A doc opened the first time (a sheet's, or one made after the move) starts from its page in the other document.
		if (home && entry.fresh) entry.doc.transact(() => copyFragment(pageFragment(home.doc, id), ydocPage(entry.doc, id)), "load");
		if (home) this.refreshMeta(entry, home, "load");
		this.attach(entry);
		this.docs.set(this.key(ref), entry);
		if (entry.fresh) this.save(entry);
		if (home) {
			// While it was closed only the other copy could change (its file, an older client): bring that in.
			this.bind(entry, home);
			entry.homeChanged = !entry.fresh;
			this.scheduleMirror(entry);
		}
		if (kind === "ycanvas" && entry.fresh) this.scheduleSnapshot(entry);
		return entry;
	}

	private attach(entry: LiveEntry): void {
		entry.doc.on("update", (update: Uint8Array, origin: unknown) => {
			if (origin !== "api" && origin !== "load") this.deps.emitUpdate(entry.ref, b64(update));
			if (origin === "load") return;
			this.scheduleSave(entry);
			if (entry.kind === "ycanvas") this.scheduleSnapshot(entry);
		});
		if (entry.kind === "ydoc") {
			ydocPage(entry.doc, entry.id).observeDeep((_events, tx) => {
				if (tx.origin === MIRROR || tx.origin === "load") return;
				entry.liveChanged = true;
				this.scheduleMirror(entry);
			});
		}
	}

	/** Watches the other copy of the page, in `home` (again after it was replaced: `DocStore.adopt`, a reopen). */
	private bind(entry: LiveEntry, home: CanvasDoc): void {
		if (entry.home === home) return;
		entry.unbind?.();
		const page = pageFragment(home.doc, entry.id);
		const seen = (_events: unknown, tx: Y.Transaction) => {
			if (tx.origin === MIRROR || tx.origin === "load") return;
			entry.homeChanged = true;
			this.scheduleMirror(entry);
		};
		page.observeDeep(seen);
		entry.home = home;
		entry.unbind = () => page.unobserveDeep(seen);
	}

	/**
	 * `DocStore` opened a canvas document again (`home`: what it read from the files wins) or replaced it with the
	 * API's replica (`live`: the live document's page wins): the live docs it holds pages of watch the new one.
	 */
	rebind(home: CanvasDoc, prefer: "home" | "live"): void {
		for (const entry of this.docs.values()) {
			if (!entry.homeRef || entry.home === home || entry.homeRef.workspaceId !== home.ref.workspaceId || (entry.homeRef.sheet ?? null) !== (home.ref.sheet ?? null) || home.ref.container) continue;
			this.bind(entry, home);
			if (prefer === "live") entry.liveChanged = true;
			else entry.homeChanged = true;
			this.scheduleMirror(entry);
		}
	}

	private scheduleMirror(entry: LiveEntry): void {
		if (entry.mirrorTimer) return;
		entry.mirrorTimer = setTimeout(() => {
			entry.mirrorTimer = null;
			void this.mirror(entry).catch((err) => log.warn("live_doc_mirror_failed", { doc: this.key(entry.ref), error: String(err) }));
		}, this.deps.timings?.liveMs ?? MIRROR_MS);
	}

	/** The page made the same in both documents: the live one's when both changed. */
	private async mirror(entry: LiveEntry): Promise<void> {
		if (!entry.homeRef || this.docs.get(this.key(entry.ref)) !== entry) return;
		// The other document may have been closed (or replaced) meanwhile: open it again and watch that.
		const current = this.homes.current(entry.homeRef);
		const home = current ?? (await this.homes.open(entry.homeRef));
		this.bind(entry, home);
		this.mirrorNow(entry);
	}

	private mirrorNow(entry: LiveEntry): void {
		const home = entry.home;
		if (!home || (!entry.liveChanged && !entry.homeChanged)) return;
		const live = ydocPage(entry.doc, entry.id);
		const other = pageFragment(home.doc, entry.id);
		if (entry.liveChanged) applyNodeToFragment(other, fragmentToNode(live), MIRROR);
		else applyNodeToFragment(live, fragmentToNode(other), MIRROR);
		entry.liveChanged = entry.homeChanged = false;
		this.refreshMeta(entry, home, MIRROR);
	}

	/** The doc's title and bundle, from the docs list, for whoever has only the live document (the API's `doc_meta`). */
	private refreshMeta(entry: LiveEntry, home: CanvasDoc, origin: unknown): void {
		const meta = getDoc(home.doc, entry.id);
		if (!meta) return;
		const dir = home.dir;
		const file = docFiles(readDocs(home.doc), layoutVersion(dir), parseDocIndex(safeReadText(dir, DOCS_INDEX)) ?? []).get(entry.id);
		const bundle = file ? (bundleOfDocFile(file) ?? file) : "";
		const map = ydocMeta(entry.doc);
		if (map.get("title") === meta.title && map.get("bundle") === bundle && map.get("id") === entry.id) return;
		entry.doc.transact(() => {
			map.set("id", entry.id);
			map.set("title", meta.title);
			map.set("bundle", bundle);
		}, origin);
	}

	private scheduleSave(entry: LiveEntry): void {
		if (entry.saveTimer) return;
		entry.saveTimer = setTimeout(() => {
			entry.saveTimer = null;
			this.save(entry);
		}, this.deps.timings?.liveMs ?? SAVE_MS);
	}

	/** Writes a live document's state for the workspace user, making its directories as theirs. */
	private write(dir: string, account: WorkspaceAccount, file: string, doc: Y.Doc): void {
		const parts = dirname(file).split("/");
		for (let i = 1; i <= parts.length; i++) this.deps.chown(safeMkdir(dir, parts.slice(0, i).join("/")), account);
		this.deps.chown(safeWrite(dir, file, Y.encodeStateAsUpdate(doc)), account);
	}

	private save(entry: LiveEntry): void {
		if (entry.saveTimer) clearTimeout(entry.saveTimer);
		entry.saveTimer = null;
		try {
			this.write(entry.dir, entry.account, entry.file, entry.doc);
		} catch (err) {
			log.warn("live_doc_save_failed", { doc: this.key(entry.ref), error: (err as Error).message });
		}
	}

	private scheduleSnapshot(entry: LiveEntry): void {
		if (entry.snapshotTimer) return;
		entry.snapshotTimer = setTimeout(() => {
			entry.snapshotTimer = null;
			this.snapshot(entry);
		}, this.deps.timings?.liveMs ?? SNAPSHOT_MS);
	}

	/** An extra canvas, as a file in its bundle. */
	private snapshot(entry: LiveEntry): void {
		if (entry.snapshotTimer) clearTimeout(entry.snapshotTimer);
		entry.snapshotTimer = null;
		const text = `${JSON.stringify({ blocks: readBlocks(entry.doc), edges: readEdges(entry.doc), settings: readSettings(entry.doc) }, null, 2)}\n`;
		try {
			this.deps.chown(safeWrite(entry.dir, `${entry.id}/${CANVAS_SNAPSHOT}`, text), entry.account);
			this.deps.touched(entry.account);
		} catch (err) {
			log.warn("live_canvas_snapshot_failed", { doc: this.key(entry.ref), error: (err as Error).message });
		}
	}

	async state(ref: DocRef): Promise<{ state: string; fresh: boolean }> {
		const entry = await this.open(ref);
		return { state: b64(Y.encodeStateAsUpdate(entry.doc)), fresh: entry.fresh };
	}

	async apply(ref: DocRef, update: string): Promise<void> {
		const entry = await this.open(ref);
		Y.applyUpdate(entry.doc, Buffer.from(update, "base64"), "api");
	}

	/** Replaces the document wholesale with the API's replica. */
	async adopt(ref: DocRef, state: string): Promise<void> {
		const old = await this.open(ref);
		this.close(old, false);
		const entry: LiveEntry = { ...old, doc: new Y.Doc(), fresh: false, home: null, unbind: null, liveChanged: false, homeChanged: false, mirrorTimer: null, saveTimer: null, snapshotTimer: null };
		Y.applyUpdate(entry.doc, Buffer.from(state, "base64"), "load");
		this.attach(entry);
		this.docs.set(this.key(entry.ref), entry);
		this.save(entry);
		if (entry.kind === "ycanvas") this.snapshot(entry);
		if (old.home) {
			this.bind(entry, old.home);
			entry.liveChanged = true;
			this.scheduleMirror(entry);
		}
	}

	/** An agent starts on a section of a doc, keeps at it, or is done (A30). */
	async mark(ref: DocRef, key: string, input: { agent: string; runId?: string; section: string | null; for?: string }, done: boolean): Promise<void> {
		const entry = await this.open(ref);
		if (done) clearAgentMark(entry.doc, key, Date.now(), "agent");
		else markAgentEditing(entry.doc, key, input, Date.now(), "agent");
	}

	/** The page to export: the live document's, once the workspace moved; null before (the caller reads the old one). */
	async page(ref: DocRef): Promise<Y.XmlFragment | null> {
		const ws = await this.homes.open({ workspaceId: ref.workspaceId, container: null, sheet: null });
		if (!docsInYdoc(ws.doc) || !ref.live) return null;
		const entry = await this.open(ref);
		return ydocPage(entry.doc, entry.id);
	}

	/** The move of the workspace's docs into documents of their own, or back (`migrate/docs-to-ydoc.ts`). */
	async migrate(workspaceId: string, options: { dryRun?: boolean; rollback?: boolean }) {
		const ref: DocRef = { workspaceId, container: null, sheet: null };
		const home = await this.homes.open(ref);
		const { dir, account } = this.deps.dirFor(ref);
		const made = new Map<string, Y.Doc>();
		const openDoc = (id: string): Y.Doc => {
			const open = this.docs.get(`${workspaceId}:ydoc:${id}`);
			if (open) return open.doc;
			let doc = made.get(id);
			if (!doc) {
				doc = new Y.Doc();
				const saved = safeRead(dir, liveStateFile(dir, "ydoc", id), MAX_STATE);
				if (saved) Y.applyUpdate(doc, saved, "load");
				made.set(id, doc);
			}
			return doc;
		};
		try {
			const result = migrateDocsToYdoc(
				home.doc,
				{
					has: (id) => this.docs.has(`${workspaceId}:ydoc:${id}`) || statPath(dir, liveStateFile(dir, "ydoc", id)) !== null,
					doc: openDoc,
					save: (id) => this.write(dir, account, liveStateFile(dir, "ydoc", id), openDoc(id)),
				},
				options,
			);
			// Rolled back: the live documents close (what they had is in the pages again); their state stays for a next move.
			if (options.rollback && !options.dryRun) await this.closeWorkspace(workspaceId);
			return result;
		} catch (err) {
			if ((err as { code?: string }).code === "not_migrated") throw new RpcError("not_migrated", (err as Error).message);
			throw err;
		} finally {
			for (const doc of made.values()) doc.destroy();
		}
	}

	private close(entry: LiveEntry, flush = true): void {
		if (flush) {
			try {
				if (entry.mirrorTimer) this.mirrorNow(entry);
				if (entry.saveTimer) this.save(entry);
				if (entry.snapshotTimer) this.snapshot(entry);
			} catch (err) {
				log.warn("live_doc_flush_failed", { doc: this.key(entry.ref), error: String(err) });
			}
		}
		for (const timer of [entry.mirrorTimer, entry.saveTimer, entry.snapshotTimer]) if (timer) clearTimeout(timer);
		entry.unbind?.();
		entry.doc.destroy();
	}

	async closeWorkspace(workspaceId: string): Promise<void> {
		for (const [key, entry] of [...this.docs]) {
			if (entry.ref.workspaceId !== workspaceId) continue;
			this.close(entry);
			this.docs.delete(key);
		}
	}

	stop(): void {
		for (const entry of this.docs.values()) this.close(entry);
		this.docs.clear();
	}
}
