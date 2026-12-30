/**
 * Uploads with progress (A11): files dropped on or picked for a folder go up a few at a time, each with its share
 * done, and can be cancelled while in flight or tried again when they fail. When a batch is in, `ondone` gets the
 * paths that arrived (the Files page then moves them into the open folder). `UploadProgress.svelte` draws it.
 */
import { errorText } from "#lib/format/nav.ts";
import { uploadFile, type UploadOptions } from "#lib/uploads.ts";

export type UploadStatus = "queued" | "uploading" | "done" | "failed" | "cancelled";

export interface UploadEntry {
	id: string;
	name: string;
	size: number;
	/** 0–1. */
	progress: number;
	status: UploadStatus;
	error: string | null;
	/** Where it landed, once done. */
	path: string | null;
}

export type Upload = (project: string, file: File, options: UploadOptions) => Promise<{ path: string }>;

interface Job {
	project: string;
	file: File;
	batch: Batch;
	abort: AbortController | null;
}

interface Batch {
	left: number;
	paths: string[];
	ondone?: (paths: string[]) => void;
}

/** How many go up at once. */
export const UPLOAD_CONCURRENCY = 3;

let seq = 0;

export class UploadQueue {
	entries = $state.raw<UploadEntry[]>([]);
	readonly #jobs = new Map<string, Job>();
	readonly #upload: Upload;
	readonly #limit: number;

	constructor(upload: Upload = uploadFile, limit = UPLOAD_CONCURRENCY) {
		this.#upload = upload;
		this.#limit = limit;
	}

	/** Still going (queued or uploading). */
	get active(): number {
		return this.entries.filter((e) => e.status === "queued" || e.status === "uploading").length;
	}

	get failed(): number {
		return this.entries.filter((e) => e.status === "failed").length;
	}

	/** All of it, by bytes: 0–1. */
	get progress(): number {
		const going = this.entries.filter((e) => e.status !== "cancelled");
		const total = going.reduce((n, e) => n + Math.max(e.size, 1), 0);
		return total ? going.reduce((n, e) => n + Math.max(e.size, 1) * (e.status === "done" ? 1 : e.progress), 0) / total : 0;
	}

	/** Puts `files` into `project`; `ondone` gets the paths that arrived once every one of them has ended. */
	add(project: string, files: readonly File[], ondone?: (paths: string[]) => void): void {
		if (!files.length) return;
		const batch: Batch = { left: files.length, paths: [], ondone };
		const added: UploadEntry[] = [];
		for (const file of files) {
			const id = `up${++seq}`;
			this.#jobs.set(id, { project, file, batch, abort: null });
			added.push({ id, name: file.name || "file", size: file.size, progress: 0, status: "queued", error: null, path: null });
		}
		this.entries = [...this.entries, ...added];
		this.#pump();
	}

	cancel(id: string): void {
		const entry = this.#entry(id);
		const job = this.#jobs.get(id);
		if (!entry || !job || (entry.status !== "queued" && entry.status !== "uploading")) return;
		job.abort?.abort();
		this.#set(id, { status: "cancelled", error: null });
		this.#end(id, null);
	}

	/** A failed (or cancelled) upload goes again, as a batch of its own. */
	retry(id: string): void {
		const entry = this.#entry(id);
		const job = this.#jobs.get(id);
		if (!entry || !job || (entry.status !== "failed" && entry.status !== "cancelled")) return;
		job.batch = { left: 1, paths: [], ondone: job.batch.ondone };
		this.#set(id, { status: "queued", progress: 0, error: null });
		this.#pump();
	}

	/** Takes away what has ended (done, cancelled); failed ones stay to be tried again. */
	clear(): void {
		const kept = this.entries.filter((e) => e.status === "queued" || e.status === "uploading" || e.status === "failed");
		for (const e of this.entries) if (!kept.includes(e)) this.#jobs.delete(e.id);
		this.entries = kept;
	}

	dismiss(id: string): void {
		this.cancel(id);
		this.#jobs.delete(id);
		this.entries = this.entries.filter((e) => e.id !== id);
	}

	#entry(id: string): UploadEntry | undefined {
		return this.entries.find((e) => e.id === id);
	}

	#set(id: string, patch: Partial<UploadEntry>): void {
		this.entries = this.entries.map((e) => (e.id === id ? { ...e, ...patch } : e));
	}

	#pump(): void {
		let going = this.entries.filter((e) => e.status === "uploading").length;
		for (const entry of this.entries) {
			if (going >= this.#limit) return;
			if (entry.status !== "queued") continue;
			going += 1;
			void this.#run(entry.id);
		}
	}

	async #run(id: string): Promise<void> {
		const job = this.#jobs.get(id);
		if (!job) return;
		const abort = new AbortController();
		job.abort = abort;
		this.#set(id, { status: "uploading", progress: 0 });
		try {
			const { path } = await this.#upload(job.project, job.file, { signal: abort.signal, onProgress: (f) => this.#entry(id)?.status === "uploading" && this.#set(id, { progress: f }) });
			if (abort.signal.aborted) return;
			this.#set(id, { status: "done", progress: 1, path });
			this.#end(id, path);
		} catch (err) {
			if (abort.signal.aborted) return;
			this.#set(id, { status: "failed", error: errorText(err) });
			this.#end(id, null);
		} finally {
			job.abort = null;
			this.#pump();
		}
	}

	#end(id: string, path: string | null): void {
		const batch = this.#jobs.get(id)?.batch;
		if (!batch) return;
		if (path) batch.paths.push(path);
		batch.left -= 1;
		if (batch.left === 0 && batch.paths.length) batch.ondone?.(batch.paths);
	}
}
