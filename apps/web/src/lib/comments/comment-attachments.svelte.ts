/**
 * What a comment being written attaches, for every comment field (a prototype's pins and screens, a canvas block's
 * threads, the spec's): files picked, pasted or dropped are uploaded through the composers' one upload loop; docs,
 * blocks and workspace files dragged in or picked are attached as they are. `ready` is what the comment saves.
 */
import { MAX_COMMENT_ATTACHMENTS, type CommentAttachment } from "@yard/shared/canvas";
import type { CommentAttachmentChip, IconName, WorkRef } from "@yard/shared/ui";
import { refsOfDrop } from "@yard/shared/ui/app/composer/work.ts";
import { uploadAttachment } from "#lib/chat/composer-attachments.svelte.ts";
import { previewOf, releaseThumb } from "#lib/chat/attachment-preview.ts";

/** A file, doc or block in a comment field, before the comment is saved: `value` once a file's upload is in. */
export interface DraftAttachment extends CommentAttachmentChip {
	value?: CommentAttachment;
}

const ICON: Record<CommentAttachment["kind"], IconName> = { file: "paperclip", doc: "file-text", block: "square-dashed" };

/** The chip icon of an attachment: a prototype shows as a screen. */
export const attachmentIcon = (a: CommentAttachment): IconName => (a.kind === "block" && a.blockType === "prototype" ? "monitor" : ICON[a.kind]);

const keyOf = (a: CommentAttachment) => `${a.kind}:${a.kind === "file" ? a.path : a.id}`;

/** A saved comment's attachments as its chips; `label` and `href` name and open each where it is shown. */
export function attachmentChips(list: readonly CommentAttachment[] | undefined, label: (a: CommentAttachment) => string, href: (a: CommentAttachment) => string | undefined): CommentAttachmentChip[] {
	return (list ?? []).map((a, i) => ({ id: `${i}:${keyOf(a)}`, label: label(a), icon: attachmentIcon(a), href: href(a) }));
}

/** The name an attachment carries, else a file's last segment. */
export function attachmentName(a: CommentAttachment, fallback: string): string {
	return a.name || (a.kind === "file" ? a.path.split("/").pop() || a.path : "") || fallback;
}

export interface CommentAttachmentsOptions {
	workspaceId: () => string | null | undefined;
	toast: (text: string) => void;
	/** The block commented on: it does not attach to its own comment. */
	self?: () => string | null | undefined;
	/** The sheet a dragged block is on when the drag does not say. */
	sheetId?: () => string | null;
}

let seq = 0;

export class CommentAttachments {
	items = $state.raw<DraftAttachment[]>([]);

	constructor(private readonly options: CommentAttachmentsOptions) {}

	#room(more: number): boolean {
		if (this.items.length + more <= MAX_COMMENT_ATTACHMENTS) return true;
		this.options.toast(`A comment takes at most ${MAX_COMMENT_ATTACHMENTS} attachments.`);
		return false;
	}

	#add(value: CommentAttachment, label: string): void {
		if (this.items.some((item) => item.value && keyOf(item.value) === keyOf(value))) return;
		if (!this.#room(1)) return;
		this.items = [...this.items, { id: `att${++seq}`, label, icon: attachmentIcon(value), value }];
	}

	/** Files picked, pasted or dropped: uploaded into the workspace's attachments, then saved with the comment. */
	addFiles(files: File[]): void {
		const ws = this.options.workspaceId();
		if (!ws || !this.#room(files.length)) return;
		for (const file of files) {
			const id = `att${++seq}`;
			const name = (file.name || "file").slice(0, 200);
			// A picture shows as its thumbnail while it goes up (a video's first frame follows when it can be drawn).
			const { now, later } = previewOf(file);
			const icon: IconName = now.kind === "image" ? "image" : now.kind === "text" ? "file-text" : "paperclip";
			this.items = [...this.items, { id, label: name, icon, progress: 0, ...(now.thumb ? { thumb: now.thumb } : {}) }];
			const set = (patch: Partial<DraftAttachment>) => (this.items = this.items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
			if (now.kind === "video") void later?.then((patch) => patch.thumb && set({ thumb: patch.thumb }));
			void uploadAttachment(ws, file, ({ progress, error, path }) => set({ progress, error, ...(path ? { value: { kind: "file", path, name } } : {}) }));
		}
	}

	/** Rows dragged from the sidebar or Files, or picked in a search: files, docs and blocks attach. */
	addRefs(refs: WorkRef[]): void {
		let refused = 0;
		for (const ref of refs) {
			const name = ref.label.slice(0, 200);
			if (ref.kind === "doc") this.#add({ kind: "doc", id: ref.id, name }, ref.label || "Doc");
			else if ((ref.kind === "block" || ref.kind === "prototype") && ref.id !== this.options.self?.()) this.#add({ kind: "block", id: ref.id, sheetId: ref.sheetId ?? this.options.sheetId?.() ?? null, blockType: ref.kind === "prototype" ? "prototype" : ref.blockType, name }, ref.label || "Block");
			else if (ref.kind === "file" && ref.path && !ref.repoId) this.#add({ kind: "file", path: ref.path, name }, ref.label || ref.path);
			else refused += 1;
		}
		if (refused) this.options.toast("Only files, docs and blocks can be attached to a comment.");
	}

	drop(data: DataTransfer): void {
		this.addRefs(refsOfDrop(data));
	}

	remove(id: string): void {
		releaseThumb(this.items.find((item) => item.id === id)?.thumb);
		this.items = this.items.filter((item) => item.id !== id);
	}

	clear(): void {
		for (const item of this.items) releaseThumb(item.thumb);
		this.items = [];
	}

	/** The attachments to save, once every upload is in; null while one is still on its way or failed. */
	ready(): CommentAttachment[] | null {
		if (this.items.some((item) => !item.value)) return null;
		return this.items.flatMap((item) => (item.value ? [item.value] : []));
	}
}
