import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { boxOf, type Block, docIds, hasNoteText, type MeasureBlock, noteFilePath, noteHeightFor, placeNew, readBlocks, readSettings } from "@yard/shared/canvas";
import type { ProjectProgress } from "@yard/shared";
import type { DocRef, GitAuthor, WorkspaceAccount } from "@yard/shared/protocol";
import * as Y from "yjs";
import { CANVAS_BUNDLE, layoutVersion, runtimePath } from "../fs/layout.ts";
import type { DirWatch } from "./watch.ts";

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
	/**
	 * `settleMs`: how long after a change on disk the files are looked at. `rescanMs`: how often they are looked at
	 * anyway, for changes a file-system watch does not report (a network file system, a watch that could not be made).
	 * `liveMs`: how soon a live document's page is mirrored and its state saved (`live-store.ts`).
	 */
	timings?: { materializeMs?: number; autosaveMs?: number; settleMs?: number; rescanMs?: number; liveMs?: number };
}

// Everything below is relative to a canvas directory the workspace user controls, and is only ever
// touched through `fs/safe.ts`: the runner usually runs as root and must not follow a planted symlink.
export const META_DIR = ".yard/canvas";
/**
 * The canvas's connectors and settings, beside the block metadata (neither parses as a block). These v1 paths are
 * also the keys `CanvasDoc.metas` keeps them under; the files are at `edgesFileOf` / `settingsFileOf`.
 */
export const EDGES_FILE = `${META_DIR}/edges.json`;
export const SETTINGS_FILE = `${META_DIR}/settings.json`;
/**
 * Where a canvas directory keeps its block metadata: `.yard/canvas/` on layout v1, the home's canvas bundle
 * (`.yard/canvas/main.ycanvas/`, DM19) on v2. Notes stay in `canvas/` either way. Sheets and projects have no layout
 * marker of their own, so they stay on v1.
 */
export const metaDirOf = (dir: string): string => (layoutVersion(dir) === 2 ? CANVAS_BUNDLE : META_DIR);
export const edgesFileOf = (dir: string): string => `${metaDirOf(dir)}/edges.json`;
export const settingsFileOf = (dir: string): string => `${metaDirOf(dir)}/settings.json`;
/** A meta file's text as a value; undefined for none or a broken one. */
export const safeJson = (text: string | undefined): unknown => {
	try {
		return text === undefined ? undefined : JSON.parse(text);
	} catch {
		return undefined;
	}
};
/** v1 paths; use `stateFileOf` / `snapshotFileOf`, which follow the directory's layout (`.yard/runtime/` on v2). */
const STATE_FILE = ".yard/docs/canvas.ybin";
const SNAPSHOT_FILE = ".yard/snapshot.json";
export const stateFileOf = (dir: string) => runtimePath(dir, "docs", "canvas.ybin");
export const snapshotFileOf = (dir: string) => runtimePath(dir, "snapshot.json");

const DEFAULT_AUTHOR: GitAuthor = { name: "Yard", email: "yard@localhost" };

export const hash = (text: string) => createHash("sha1").update(text).digest("hex");
export const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

/** Where a block ended up, for the agent's answer: its box (the height as drawn or as best guessed). */
export const placed = (block: Block, measure: MeasureBlock, relocated = false) => ({ ...boxOf(block, measure), ...(relocated ? { relocated: true as const } : {}) });

/** One canvas document, authoritative on the runner, mirrored to plain files. */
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
	/** Watches on the directories whose files a look reads. */
	watch: DirWatch | null = null;
	/** The slow look at the files, for what the watches miss. */
	rescanTimer: ReturnType<typeof setInterval> | null = null;
	/** A look at the files asked for by a watch, after the change settled. */
	lookTimer: ReturnType<typeof setTimeout> | null = null;
	/** A look skipped because our own write was pending: taken once that write is out. */
	lookMissed = false;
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
		return join(this.dir, metaDirOf(this.dir));
	}

	get stateFile(): string {
		return join(this.dir, stateFileOf(this.dir));
	}
}

/** Where the files a block of this canvas names are: the workspace home for every document of the workspace, the project's directory in a project. */
export function filesDir(deps: Pick<DocStoreDeps, "dirFor">, entry: CanvasDoc): string {
	return entry.ref.sheet && !entry.ref.container ? deps.dirFor({ workspaceId: entry.ref.workspaceId, container: null, sheet: null }).dir : entry.dir;
}

/** Heights of the notes of a canvas as their text suggests, for placing new blocks around notes that size themselves. */
export function measure(entry: CanvasDoc): MeasureBlock {
	return (b) => (hasNoteText(b) ? noteHeightFor(entry.texts.get(noteFilePath(b)) ?? "", b.w) : undefined);
}

/**
 * Where a block the runner adds goes (a note an agent wrote, an excerpt): by the canvas's layout, covering nothing.
 * The web app places what a person adds with the same search (`placeNew`).
 */
export function place(entry: CanvasDoc, w: number, h: number, near?: { x: number; y: number }): { x: number; y: number } {
	return placeNew(readBlocks(entry.doc), w, h, readSettings(entry.doc).layout, { measure: measure(entry), near });
}

/** How many connectors an `edges.json` as last written (or read) holds. */
export function countEdges(text: string | undefined): number {
	try {
		const parsed: unknown = JSON.parse(text ?? "[]");
		return Array.isArray(parsed) ? parsed.length : 0;
	} catch {
		return 0;
	}
}

/** A block's content with position and size left out, for telling a move from an edit. */
export function withoutGeometry(block: Block): string {
	const { x: _x, y: _y, w: _w, h: _h, ...rest } = block;
	return JSON.stringify(rest);
}

export function describe(block: Block): string {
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
