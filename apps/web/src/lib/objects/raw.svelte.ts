/**
 * Raw on an object page (plan A5, §2.1): the bundle as folder and files, `.meta/` included, each file editable in a
 * tab. A file with a schema (`.meta/meta.json` of a doc is `yard/doc@1`) is checked as it is typed, and Save stays off
 * while it is invalid; the runner checks again before it writes (`PUT /v1/objects/{id}/file`) and refuses a save over
 * a file that changed since it was opened. Built on View / Raw (`lib/patterns/view-raw.svelte.ts`): the same object,
 * toggle and `view.raw` command (⌥R, ⇧⌘R).
 */
import { bundleFileSchema, validateBundleFile, type BundleKind, type ValidationIssue } from "@yard/shared/objects";
import { untrack } from "svelte";
import { type RawReader, ViewRawState } from "#lib/patterns/view-raw.svelte.ts";

export interface RawTreeEntry {
	path: string;
	dir: boolean;
	size: number;
	schema: string | null;
	readOnly?: boolean;
	mtimeMs?: number;
}

export type RawSaveAnswer = { ok: true; size: number; mtimeMs: number } | { ok: false; reason: "invalid" | "conflict"; errors: ValidationIssue[]; mtimeMs: number | null };

/** What Raw reads and writes: the objects API in the app, fakes in tests. */
export interface RawEditIO extends RawReader {
	tree(objectId: string): Promise<{ files: RawTreeEntry[] }>;
	file(objectId: string, path: string): Promise<{ content: string; encoding: "utf8" | "base64"; truncated: boolean; mtimeMs?: number }>;
	save(objectId: string, path: string, body: { content: string; encoding: "utf8"; baseMtimeMs?: number }): Promise<RawSaveAnswer>;
}

/** One open file: as read, as edited, and why it cannot be edited (binary, cut short, read only). */
export interface RawBuffer {
	path: string;
	base: string;
	text: string;
	mtimeMs: number | undefined;
	/** Why it is read only; null when it can be edited. */
	locked: string | null;
}

/** A row of the bundle's tree in the Raw column. */
export interface RawTreeRow {
	path: string;
	name: string;
	dir: boolean;
	depth: number;
	size: number;
	/** A folder's direct entries. */
	children?: number;
	/** What the folder is for, beside its name: `.meta` is Yard's. */
	note?: string;
}

/** Folders whose names say what Yard keeps in them. */
const FOLDER_NOTES: Record<string, string> = { ".meta": "Yard meta" };

/** The bundle's entries as tree rows, folders first at each level, by name. */
export function rawTreeRows(entries: readonly RawTreeEntry[]): RawTreeRow[] {
	const sorted = [...entries].sort((a, b) => {
		const pa = a.path.split("/");
		const pb = b.path.split("/");
		for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
			if (pa[i] === pb[i]) continue;
			const aDir = i < pa.length - 1 || a.dir;
			const bDir = i < pb.length - 1 || b.dir;
			if (aDir !== bDir) return aDir ? -1 : 1;
			return (pa[i] ?? "").localeCompare(pb[i] ?? "");
		}
		return pa.length - pb.length;
	});
	const counts = new Map<string, number>();
	for (const e of entries) {
		const cut = e.path.lastIndexOf("/");
		if (cut > 0) counts.set(e.path.slice(0, cut), (counts.get(e.path.slice(0, cut)) ?? 0) + 1);
	}
	return sorted.map((e) => {
		const name = e.path.slice(e.path.lastIndexOf("/") + 1);
		const row: RawTreeRow = { path: e.path, name, dir: e.dir, depth: e.path.split("/").length - 1, size: e.size };
		if (e.dir) {
			row.children = counts.get(e.path) ?? 0;
			if (FOLDER_NOTES[name]) row.note = FOLDER_NOTES[name];
		}
		return row;
	});
}

/**
 * The lines (1-based) of `text` edited since `base`: what lies between the lines both share at the start and at the
 * end. Lines only taken away mark the line where they were.
 */
export function changedLines(base: string, text: string): number[] {
	if (base === text) return [];
	const a = base.split("\n");
	const b = text.split("\n");
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
	const out: number[] = [];
	for (let line = head + 1; line <= b.length - tail; line++) out.push(line);
	return out.length ? out : [Math.min(head + 1, b.length)];
}

/** "3.1 KB": a bundle's or a file's size. */
export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The language a file is shown as in the status bar. */
export function formatOf(path: string): string {
	const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
	return ({ json: "JSON", md: "Markdown", yaml: "YAML", yml: "YAML", ts: "TypeScript", js: "JavaScript", html: "HTML", css: "CSS", svg: "SVG" } as Record<string, string>)[ext] ?? "Text";
}

export class RawEditState extends ViewRawState {
	/** Every entry of the bundle, folders too, for the tree. */
	entries = $state.raw<RawTreeEntry[]>([]);
	/** Open files, in tab order. */
	tabs = $state<string[]>([]);
	buffers = $state.raw<Record<string, RawBuffer>>({});
	saving = $state(false);
	/** What the runner refused at the last Save (a conflict, or its own schema check). */
	refused = $state<string | null>(null);
	#loadSeq = 0;

	constructor(
		readonly io: RawEditIO,
		/** The bundle's kind: which of its files a schema checks. */
		readonly kind: () => BundleKind | null,
	) {
		super(io);
	}

	override setObject(objectId: string | null): () => void {
		// Untracked, as in ViewRawState.setObject: a page calls this from an effect.
		untrack(() => {
			if (objectId === this.objectId) return;
			this.entries = [];
			this.tabs = [];
			this.buffers = {};
			this.refused = null;
		});
		return super.setObject(objectId);
	}

	override async load(): Promise<void> {
		const id = this.objectId;
		if (!id) return;
		const seq = ++this.#loadSeq;
		this.loading = true;
		this.error = null;
		try {
			const tree = await this.io.tree(id);
			if (seq !== this.#loadSeq || id !== this.objectId) return;
			this.entries = tree.files;
			this.files = tree.files
				.filter((f) => !f.dir)
				.map(({ path, size, schema }) => ({ path, size, schema }))
				.sort((a, b) => Number(!!b.schema) - Number(!!a.schema) || a.path.localeCompare(b.path));
			const first = this.files[0]?.path ?? null;
			if (first && !this.path) await this.open(first);
		} catch (err) {
			if (seq === this.#loadSeq) this.error = err instanceof Error ? err.message : String(err);
		} finally {
			if (seq === this.#loadSeq) this.loading = false;
		}
	}

	/** Opens a file in a tab (or goes to its tab). */
	override async open(path: string): Promise<void> {
		const id = this.objectId;
		if (!id) return;
		this.path = path;
		if (!this.tabs.includes(path)) this.tabs = [...this.tabs, path];
		if (this.buffers[path]) return this.#show(path);
		try {
			const file = await this.io.file(id, path);
			if (this.objectId !== id) return;
			const entry = this.entries.find((e) => e.path === path);
			const locked = file.encoding === "base64" ? "A binary file: nothing to show as text." : file.truncated ? "Only the start of this file is shown, so it cannot be saved here." : entry?.readOnly ? "This file is kept by Yard and is read only." : null;
			const text = file.encoding === "base64" ? "" : file.content;
			this.buffers = { ...this.buffers, [path]: { path, base: text, text, mtimeMs: file.mtimeMs ?? entry?.mtimeMs, locked } };
			if (this.path === path) this.#show(path);
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	#show(path: string): void {
		const buffer = this.buffers[path];
		this.text = buffer?.text ?? "";
		this.note = buffer?.locked ?? null;
		this.error = null;
	}

	/** Closes a tab; an edited file keeps its edit until Revert or Save. */
	close(path: string): void {
		const at = this.tabs.indexOf(path);
		if (at < 0) return;
		this.tabs = this.tabs.filter((p) => p !== path);
		if (this.path === path) {
			const next = this.tabs[Math.min(at, this.tabs.length - 1)] ?? null;
			this.path = next;
			if (next) this.#show(next);
		}
	}

	/** The editor's text changed. */
	edit(text: string): void {
		const path = this.path;
		const buffer = path ? this.buffers[path] : null;
		if (!path || !buffer || buffer.locked) return;
		this.text = text;
		this.refused = null;
		this.buffers = { ...this.buffers, [path]: { ...buffer, text } };
	}

	get current(): RawBuffer | null {
		return this.path ? (this.buffers[this.path] ?? null) : null;
	}

	isDirty(path: string): boolean {
		const buffer = this.buffers[path];
		return !!buffer && buffer.text !== buffer.base;
	}

	/** The open files with edits not saved. */
	get dirtyPaths(): string[] {
		return Object.values(this.buffers)
			.filter((b) => b.text !== b.base)
			.map((b) => b.path);
	}

	/** Lines that differ between the file as read and as edited: "Edited · 3 changes". */
	get changes(): number {
		const buffer = this.current;
		if (!buffer || buffer.text === buffer.base) return 0;
		const a = buffer.base.split("\n");
		const b = buffer.text.split("\n");
		let n = Math.abs(a.length - b.length);
		for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++;
		return Math.max(1, n);
	}

	/** The schema the current file follows, if any. */
	get schema(): string | null {
		const kind = this.kind();
		return kind && this.path ? (bundleFileSchema(kind, this.path)?.schema ?? null) : null;
	}

	/** Problems the schema finds in the current file's text; none for a file nothing checks. */
	get issues(): ValidationIssue[] {
		const kind = this.kind();
		const buffer = this.current;
		if (!kind || !buffer || buffer.locked) return [];
		const result = validateBundleFile(kind, buffer.path, buffer.text);
		return result.ok ? [] : result.errors;
	}

	get canSave(): boolean {
		const buffer = this.current;
		return !!buffer && !buffer.locked && buffer.text !== buffer.base && this.issues.length === 0 && !this.saving;
	}

	revert(): void {
		const buffer = this.current;
		if (!buffer) return;
		this.buffers = { ...this.buffers, [buffer.path]: { ...buffer, text: buffer.base } };
		this.text = buffer.base;
		this.refused = null;
	}

	/** Saves the current file. Does nothing while it is invalid: the schema's errors say what to fix. */
	async save(): Promise<boolean> {
		const id = this.objectId;
		const buffer = this.current;
		if (!id || !buffer || !this.canSave) return false;
		this.saving = true;
		this.refused = null;
		try {
			const answer = await this.io.save(id, buffer.path, { content: buffer.text, encoding: "utf8", baseMtimeMs: buffer.mtimeMs });
			if (!answer.ok) {
				this.refused =
					answer.reason === "conflict" ? "The file changed since it was opened. Revert to load it again." : (answer.errors[0]?.message ?? "The runner refused the file.");
				return false;
			}
			const now = this.buffers[buffer.path] ?? buffer;
			this.buffers = { ...this.buffers, [buffer.path]: { ...now, base: buffer.text, mtimeMs: answer.mtimeMs } };
			this.entries = this.entries.map((e) => (e.path === buffer.path ? { ...e, size: answer.size, mtimeMs: answer.mtimeMs } : e));
			return true;
		} catch (err) {
			this.refused = err instanceof Error ? err.message : String(err);
			return false;
		} finally {
			this.saving = false;
		}
	}

	/** Reads the current file again from disk (after a conflict). */
	async reload(): Promise<void> {
		const path = this.path;
		if (!path) return;
		const { [path]: _, ...rest } = this.buffers;
		this.buffers = rest;
		this.refused = null;
		await this.open(path);
	}

	/** The bundle's total size and file count, for the column's head. */
	get summary(): { files: number; size: number } {
		const files = this.entries.filter((e) => !e.dir);
		return { files: files.length, size: files.reduce((n, f) => n + f.size, 0) };
	}
}
