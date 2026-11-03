/**
 * What a prompt box attaches: files uploaded into the workspace's attachments with their progress, files already in
 * the workspace named with `@`, and a screenshot of the screen. The one upload loop of every composer (a chat, the
 * work composer, a comment): a file that does not go up stays in the list with why, and can be tried again.
 */
import { homePath, type CodeRoot } from "#lib/code/roots.ts";
import { errorText } from "#lib/format/nav.ts";
import { uploadFile } from "#lib/uploads.ts";
import { captureScreen } from "./screen-capture.ts";

/** One attachment of a prompt box, as `Composer` draws it: `path` once it is in the workspace. */
export interface ComposerFile {
	id: string;
	name: string;
	/** 0–1 while the bytes are in flight (at most 0.99 until the workspace has the file). */
	progress?: number;
	/** Why it did not go up: it stays out of the message until it is tried again. */
	error?: string;
	/** Where it is in the workspace, from the home (`uploads/…`, `~/workspace/…`). */
	path?: string;
}

/** What an upload tells while it runs: its progress, then its path or why it stopped. */
export type UploadPatch = Pick<ComposerFile, "progress" | "error" | "path">;

/**
 * Uploads one file as an attachment and reports on it: progress (held under 1 until the workspace has it), then
 * the path, or the reason it stopped. Resolves to the path, or null.
 */
export async function uploadAttachment(workspaceId: string, file: File, set: (patch: UploadPatch) => void, options: { container?: string } = {}): Promise<string | null> {
	set({ progress: 0, error: undefined });
	try {
		const { path } = await uploadFile(workspaceId, file, { purpose: "attachments", container: options.container, onProgress: (fraction) => set({ progress: Math.min(fraction, 0.99) }) });
		set({ path, progress: undefined });
		return path;
	} catch (err) {
		set({ progress: undefined, error: `Upload stopped: ${errorText(err)}` });
		return null;
	}
}

let seq = 0;

export class ComposerAttachments {
	items = $state.raw<ComposerFile[]>([]);
	/** The files of uploads that stopped, kept for Retry. */
	readonly #files = new Map<string, File>();
	readonly #workspaceId: () => string;

	constructor(workspaceId: () => string) {
		this.#workspaceId = workspaceId;
	}

	/** Something is still on its way up. */
	get uploading(): boolean {
		return this.items.some((item) => item.progress !== undefined);
	}

	/** The paths that go with the message: what is in the workspace, not what failed or is still uploading. */
	get paths(): string[] {
		return this.items.flatMap((item) => (item.path ? [item.path] : []));
	}

	/** Files picked, pasted or dropped: each uploaded, a chip with its progress meanwhile. */
	attach(files: Iterable<File>): void {
		for (const file of files) {
			const id = `att-${++seq}`;
			this.items = [...this.items, { id, name: file.name || "pasted file", progress: 0 }];
			this.#upload(id, file);
		}
	}

	/** Tries a stopped upload again. */
	retry(id: string): void {
		const file = this.#files.get(id);
		if (file) this.#upload(id, file);
	}

	/** Files already in the workspace (picked in Files, named with `@`): attached as they are, nothing is uploaded, each once. */
	addPaths(entries: { name: string; path: string }[]): void {
		const have = new Set(this.paths);
		const fresh = entries.filter((entry) => !have.has(entry.path) && have.add(entry.path));
		this.items = [...this.items, ...fresh.map((entry) => ({ id: `path-${++seq}`, name: entry.name, path: entry.path }))];
	}

	/** An `@file`: a file of `root` (the workspace's own when left out) named by its path there. */
	mention(path: string, root?: CodeRoot): void {
		this.addPaths([{ name: path.split("/").pop() || path, path: root ? homePath(root, path) : path }]);
	}

	/** A picture of the screen, as a file of the message. False when the screen was not shared. */
	async screenshot(): Promise<boolean> {
		const shot = await captureScreen().catch(() => null);
		if (shot) this.attach([shot]);
		return !!shot;
	}

	remove(id: string): void {
		this.#files.delete(id);
		this.items = this.items.filter((item) => item.id !== id);
	}

	clear(): void {
		this.#files.clear();
		this.items = [];
	}

	#upload(id: string, file: File): void {
		this.#files.set(id, file);
		const set = (patch: UploadPatch) => {
			// Taken off while it was going up: nothing to report.
			if (!this.items.some((item) => item.id === id)) return;
			this.items = this.items.map((item) => (item.id === id ? { ...item, ...patch } : item));
		};
		void uploadAttachment(this.#workspaceId(), file, set).then((path) => path && this.#files.delete(id));
	}
}
