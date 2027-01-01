/**
 * The comments of a prototype's page (`PrototypePageState`): numbered threads with their replies, pins and areas on a
 * screen's picture, quotes of its words, the fields that write, edit and delete them, and what those fields attach.
 */
import { type CommentAttachment, commentState, PROTOTYPE_COMMENT_MAX, type PrototypeComment } from "@yard/shared/canvas";
import type { CommentAttachmentChip, CommentItem, ComposerAttachFind, ScreenPin, WorkRef } from "@yard/shared/ui";
import type { PasteTextRule } from "@yard/shared";
import { attachmentChips, attachmentName, CommentAttachments, type DraftAttachment } from "#lib/comments/comment-attachments.svelte.ts";
import { attachables } from "#lib/chat/attachables.ts";
import { pasteTextRule } from "#lib/chat/paste-text.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { wordsOfPage } from "./page-words.ts";
import { PrototypeRounds } from "./prototype-rounds.svelte.ts";

/** Which field an attachment goes to: the popover's (a pin, a reply) or the one under a screen shown large. */
type AttachTarget = "pin" | "screen";

/** "10 min ago", as a comment says it. */
const age = (iso: string): string => relativeTime(iso).replace(/^(\d+)m ago$/, "$1 min ago").replace(/^(\d+)h ago$/, "$1 h ago");

export abstract class PrototypeComments extends PrototypeRounds {
	/** The screen whose comments popover is open. */
	commentsOf = $state<string | null>(null);
	/** The pin open on the screen shown large (a comment id). */
	pin = $state<string | null>(null);
	/** A pin being placed: where it goes, before its comment is saved. */
	newPin = $state.raw<{ x: number; y: number; w?: number; h?: number } | null>(null);
	/** Words of the screen a comment being written is about. */
	quote = $state<string | null>(null);
	/** The words of the page of the screen on show. */
	words = $state.raw<string[]>([]);
	/** The text in the comments field. */
	draft = $state("");
	/** The text in the field under a screen shown large: a comment on the whole screen. */
	screenDraft = $state("");
	/** The comment "Reply" was pressed on. */
	replyTo = $state<string | null>(null);
	/** The viewer's own comment or reply being edited, with its text as it is being changed. */
	editing = $state.raw<{ id: string; text: string } | null>(null);
	/** What the comments field attaches to the comment it saves. */
	readonly #pinFiles = new CommentAttachments({ workspaceId: () => this.session.project?.id, toast: (text) => this.session.toast(text), self: () => this.blockId, sheetId: () => this.sheet.id });
	/** What the field under a screen shown large attaches to its comment on the whole screen. */
	readonly #screenFiles = new CommentAttachments({ workspaceId: () => this.session.project?.id, toast: (text) => this.session.toast(text), self: () => this.blockId, sheetId: () => this.sheet.id });

	get attached(): DraftAttachment[] {
		return this.#pinFiles.items;
	}

	get screenAttached(): DraftAttachment[] {
		return this.#screenFiles.items;
	}

	#replies(commentId: string): PrototypeComment[] {
		return this.block?.comments.filter((c) => c.replyTo === commentId) ?? [];
	}

	/** The viewer wrote it and it is still open: Edit and Delete. */
	#mine(c: PrototypeComment): boolean {
		return this.canComment && !c.agent && !!c.authorId && c.authorId === this.canvas.host.user.id && commentState(c) === "open";
	}

	/** A comment as the page lists it, numbered as its pin, with its replies under it. */
	#item(c: PrototypeComment, n?: number): CommentItem {
		return {
			id: c.id,
			pin: n,
			author: c.author,
			when: age(c.at),
			text: c.quote ? `“${c.quote}” ${c.text}` : c.text,
			agent: c.agent,
			state: commentState(c),
			editable: this.#mine(c),
			removable: this.#mine(c),
			attachments: this.#shown(c.attachments),
			replies: n === undefined ? [] : this.#replies(c.id).map((r) => this.#item(r)),
		};
	}

	commentItems(screenId: string, only?: string): CommentItem[] {
		return this.threads(screenId)
			.map((c, i) => ({ c, n: i + 1 }))
			.filter(({ c }) => !only || c.id === only)
			.map(({ c, n }) => this.#item(c, n));
	}

	#label(a: CommentAttachment): string {
		if (a.kind === "file") return attachmentName(a, a.path);
		if (a.kind === "doc") return a.name || "Doc";
		const block = this.canvas.byId.get(a.id);
		return a.name || (block ? this.canvas.titleOf(block) : "") || "Block";
	}

	/** A comment's attachments as its chips: a file opens from Files, a doc on its page. */
	#shown(list: readonly CommentAttachment[] | undefined): CommentAttachmentChip[] {
		return attachmentChips(list, (a) => this.#label(a), (a) => (a.kind === "file" ? this.canvas.host.fileUrl(a.path) : undefined));
	}

	pins(screenId: string): ScreenPin[] {
		return this.threads(screenId).flatMap((c, i) => (c.x !== undefined && c.y !== undefined ? [{ id: c.id, n: i + 1, x: c.x, y: c.y, ...(c.w && c.h ? { w: c.w, h: c.h } : {}) }] : []));
	}

	closePopovers(): void {
		this.commentsOf = null;
		this.pin = null;
		this.newPin = null;
		this.quote = null;
		this.replyTo = null;
		this.draft = "";
		this.#pinFiles.clear();
		this.editing = null;
	}

	/** Empties the field under a screen shown large: a comment written for one screen does not follow to the next. */
	protected clearScreenComment(): void {
		this.screenDraft = "";
		this.#screenFiles.clear();
	}

	// ── Attachments of the comment being written ──────────────────────────

	/** The paperclip's search: the docs of the library and the blocks of its document. */
	get attachFind(): ComposerAttachFind {
		return this.#find("pin");
	}

	/** The same search for the field under a screen shown large. */
	get screenAttachFind(): ComposerAttachFind {
		return this.#find("screen");
	}

	#find(to: AttachTarget): ComposerAttachFind {
		const sheet = this.sheet;
		const found = attachables({ kind: "project", id: null }, {
			docs: [],
			blocks: { entries: this.canvas.blocks.filter((b) => b.id !== this.blockId).map((block) => ({ block, title: this.canvas.titleOf(block) })), sheetId: sheet.id, sheetName: sheet.name },
			projects: [],
		});
		return { place: "In this workspace", items: found.items, onpick: (id) => this.attachRefs([found.refOf(id)].filter((ref): ref is WorkRef => !!ref), to) };
	}

	#files(to: AttachTarget): CommentAttachments {
		return to === "screen" ? this.#screenFiles : this.#pinFiles;
	}

	/** Long pasted text goes in as a file: at the person's threshold, or past what a comment may hold. */
	get pasteText(): PasteTextRule {
		return pasteTextRule(PROTOTYPE_COMMENT_MAX);
	}

	/** Files picked, pasted or dropped: uploaded into the workspace's attachments, then saved with the comment. */
	attachFiles(files: File[], to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).addFiles(files);
	}

	/** Rows dragged from the sidebar or Files, or picked in the paperclip's search: files, docs and blocks attach. */
	attachRefs(refs: WorkRef[], to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).addRefs(refs);
	}

	attachDrop(data: DataTransfer, to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).drop(data);
	}

	unattach(id: string, to: AttachTarget = "pin"): void {
		this.#files(to).remove(id);
	}

	/** The attachments to save, once every upload is in; null while one is still on its way or failed. */
	#ready(to: AttachTarget = "pin"): CommentAttachment[] | null {
		return this.#files(to).ready();
	}

	// ── Writing, editing and deleting ─────────────────────────────────────

	/** The comment count of a screen was pressed: its comments, or closed again. */
	toggleComments(screenId: string): void {
		const open = this.commentsOf === screenId;
		this.closePopovers();
		if (!open) this.commentsOf = screenId;
	}

	openPin(commentId: string): void {
		const open = this.pin === commentId;
		this.closePopovers();
		if (!open) {
			this.pin = commentId;
			this.replyTo = commentId;
		}
	}

	/** The picture was clicked: a new pin there, with its comment field. */
	placePin(x: number, y: number): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.newPin = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
	}

	/** The picture was dragged over: a comment on that area. */
	placeArea(x: number, y: number, w: number, h: number): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.newPin = { x, y, w, h };
	}

	/** Words of the screen were selected: a comment on them. */
	placeQuote(screenId: string, quote: string): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.quote = quote.slice(0, 1000);
		this.commentsOf = screenId;
	}

	/** The words of a screen's page, read to be selected. No page, or one that cannot be read: there are none to select. */
	async readWords(screen: { page?: string | null } | null): Promise<void> {
		this.words = [];
		if (!screen?.page) return;
		try {
			const res = await fetch(this.canvas.host.fileUrl(screen.page), { credentials: "include" });
			if (res.ok) this.words = wordsOfPage(await res.text());
		} catch {
			// Pins and areas still work.
		}
	}

	reply(commentId: string | null): void {
		this.replyTo = commentId;
	}

	/** Saves the field: the new pin's comment, a reply to the comment answered, or a comment on the whole screen. */
	submit(screenId: string): void {
		const text = this.draft.trim();
		const attachments = this.#ready();
		if (!attachments || (!text && !attachments.length) || !this.canComment) return;
		const prototypes = this.canvas.prototypes;
		const pin = this.newPin;
		if (pin) {
			const id = prototypes.addComment(this.blockId, { screen: screenId, text, x: pin.x, y: pin.y, ...(pin.w && pin.h ? { w: pin.w, h: pin.h } : {}), attachments });
			if (!id) return;
			this.newPin = null;
			this.pin = id;
			this.replyTo = id;
			this.draft = "";
			this.#pinFiles.clear();
			return;
		}
		const replyTo = this.replyTo ?? undefined;
		const quote = this.quote ?? undefined;
		if (prototypes.addComment(this.blockId, { screen: screenId, text, replyTo, quote, attachments })) {
			this.quote = null;
			this.draft = "";
			this.#pinFiles.clear();
			if (!this.pin) this.replyTo = null;
		}
	}

	/** "Edit" on one of the viewer's own comments or replies (null: stop editing). */
	edit(commentId: string | null): void {
		const comment = commentId ? this.block?.comments.find((c) => c.id === commentId) : undefined;
		this.editing = comment && this.#mine(comment) ? { id: comment.id, text: comment.text } : null;
	}

	setEditing(text: string): void {
		if (this.editing) this.editing = { ...this.editing, text };
	}

	saveEdit(): void {
		const editing = this.editing;
		if (editing && this.canvas.prototypes.editComment(this.blockId, editing.id, editing.text)) this.editing = null;
	}

	/** "Delete" on one of the viewer's own: it goes with its replies, and a pin it was closes. */
	deleteComment(commentId: string): void {
		if (!this.canvas.prototypes.removeComment(this.blockId, commentId)) return;
		if (this.editing?.id === commentId) this.editing = null;
		if (this.replyTo === commentId) this.replyTo = null;
		if (this.pin === commentId) this.closePopovers();
	}

	/** Saves the field under the screen shown large: a comment on the whole screen, without a pin. */
	commentOnScreen(screenId: string): void {
		const text = this.screenDraft.trim();
		const attachments = this.#ready("screen");
		if (!attachments || (!text && !attachments.length) || !this.canComment) return;
		if (this.canvas.prototypes.addComment(this.blockId, { screen: screenId, text, attachments })) {
			this.screenDraft = "";
			this.#screenFiles.clear();
		}
	}

	/** Who the field answers, for "Reply to Henrik". */
	get replyingTo(): { id: string; author: string } | null {
		const id = this.replyTo;
		const comment = id ? this.block?.comments.find((c) => c.id === id) : undefined;
		return comment ? { id: comment.id, author: comment.agent ? "Agent" : comment.author || "Someone" } : null;
	}
}
