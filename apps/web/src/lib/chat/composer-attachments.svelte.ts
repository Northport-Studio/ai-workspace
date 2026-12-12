/**
 * What a prompt box attaches: files uploaded into the workspace's attachments with their progress, files already in
 * the workspace named with `@`, and a screenshot of the screen. The one upload loop of every composer (a chat, the
 * work composer, a comment): a file that does not go up stays in the list with why, and can be tried again.
 */
import { homePath, type CodeRoot } from "#lib/code/roots.ts";
import { errorText } from "#lib/format/nav.ts";
import { uploadFile } from "#lib/uploads.ts";
import { captureScreen } from "./screen-capture.ts";
import { attachmentKind, type AttachmentKind } from "@yard/shared/ui/app/composer/attachment-kind.ts";
import { previewOf, releaseThumb } from "./attachment-preview.ts";
import { factsOf } from "#lib/messages/file-facts.ts";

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
	/** What it is, from its MIME type and then its name: how the composer previews it. */
	kind?: AttachmentKind;
	/** A picture to show: an object URL of the local file, a workspace file's address, or a video's first frame. */
	thumb?: string;
	/** Bytes, when known (a local file). */
	size?: number;
	/** A text file's first lines (`attachment-preview.ts`). */
	excerpt?: string;
	/** Pasted rather than picked: a message's tray says so. */
	pasted?: boolean;
	/** A PDF's pages, a table's rows, when read (`file-facts.ts`). */
	pages?: number;
	rows?: number;
}

/** Turns a path of `ComposerFile.path` (from the home) into an address the browser loads, or null when it cannot. */
export type AttachmentFileUrl = (path: string) => string | null;

/**
 * An `AttachmentFileUrl` over the workspace's file address (`session.fileUrl`): a path under `~/workspace/` or one
 * relative to the workspace loads from there; anything else in the home has no address.
 */
export function workspaceFileUrl(fileUrl: (path: string) => string): AttachmentFileUrl {
	return (path) => {
		if (path.startsWith("~/workspace/")) return fileUrl(path.slice("~/workspace/".length));
		return path.startsWith("~") || path.startsWith("/") ? null : fileUrl(path);
	};
}

/** What an upload tells while it runs: its progress, then its path or why it stopped. */
export type UploadPatch = Pick<ComposerFile, "progress" | "error" | "path">;

/**
 * Uploads one file as an attachment and reports on it: progress (held under 1 until the workspace has it), then
 * the path, or the reason it stopped. Resolves to the path, or null.
 */
export async function uploadAttachment(workspaceId: string, file: File, set: (patch: UploadPatch) => void, options: { container?: string; conversation?: string } = {}): Promise<string | null> {
	set({ progress: 0, error: undefined });
	try {
		const where = options.conversation ? { conversation: options.conversation } : { purpose: "attachments" as const, container: options.container };
		const { path } = await uploadFile(workspaceId, file, { ...where, onProgress: (fraction) => set({ progress: Math.min(fraction, 0.99) }) });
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
	readonly #fileUrl: AttachmentFileUrl | undefined;
	readonly #conversation: string | undefined;

	/**
	 * `fileUrl` loads a workspace file attached by its path (`@`, Files): pictures then show their thumbnail. With
	 * `conversation`, files go to `uploads/messages/<id>/` for its members, and a PDF's pages or a table's rows are read.
	 */
	constructor(workspaceId: () => string, fileUrl?: AttachmentFileUrl, options: { conversation?: string } = {}) {
		this.#workspaceId = workspaceId;
		this.#fileUrl = fileUrl;
		this.#conversation = options.conversation;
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
	attach(files: Iterable<File>, options: { pasted?: boolean } = {}): void {
		for (const file of files) {
			const id = `att-${++seq}`;
			// The preview is there with the chip, before the upload starts; a text's lines and a video's frame follow.
			const { now, later } = previewOf(file);
			this.items = [...this.items, { id, name: file.name || "pasted file", progress: 0, ...now, ...(options.pasted ? { pasted: true } : {}) }];
			void later?.then((patch) => this.#patch(id, patch));
			if (this.#conversation) void factsOf(file.name, file).then(({ pages, rows }) => this.#patch(id, { pages, rows }), () => undefined);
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
		this.items = [...this.items, ...fresh.map((entry) => this.#ofPath(entry))];
	}

	#ofPath(entry: { name: string; path: string }): ComposerFile {
		const kind = attachmentKind(entry.name || entry.path);
		const thumb = kind === "image" ? (this.#fileUrl?.(entry.path) ?? undefined) : undefined;
		return { id: `path-${++seq}`, name: entry.name, path: entry.path, kind, ...(thumb ? { thumb } : {}) };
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
		releaseThumb(this.items.find((item) => item.id === id)?.thumb);
		this.items = this.items.filter((item) => item.id !== id);
	}

	clear(): void {
		this.#files.clear();
		this.release(this.items);
		this.items = [];
	}

	/** Frees the local pictures of files that are gone: sent with a message, or taken off. */
	release(items: readonly ComposerFile[]): void {
		for (const item of items) releaseThumb(item.thumb);
	}

	#patch(id: string, patch: Partial<ComposerFile>): void {
		// Taken off meanwhile: nothing to report.
		if (!this.items.some((item) => item.id === id)) return;
		this.items = this.items.map((item) => (item.id === id ? { ...item, ...patch } : item));
	}

	#upload(id: string, file: File): void {
		this.#files.set(id, file);
		void uploadAttachment(this.#workspaceId(), file, (patch) => this.#patch(id, patch), { conversation: this.#conversation }).then((path) => path && this.#files.delete(id));
	}
}
