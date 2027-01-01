/**
 * One comment thread as `CommentThread` draws it, for every place that shows `CommentsState`'s threads (a canvas
 * block's popover, the spec beside a project's canvas): the comments mapped to `CommentItem`, and the drafts, reply,
 * resolve and delete wired to the state. `threadProps` and `newThreadProps` are spread on a `CommentThread`.
 */
import type { CommentAttachment } from "@yard/shared/canvas";
import { mentionHandle, type CommentItem, type CommentMention, type IconName } from "@yard/shared/ui";
import { relativeTime } from "#lib/workspace/time.ts";
import { COMMENT_BODY_MAX, COMMENT_REACTIONS, type CommentReactionDto, type CommentReactionId } from "@yard/shared/contract";
import { pasteTextRule } from "#lib/chat/paste-text.ts";
import { canCaptureScreen, captureScreen } from "#lib/chat/screen-capture.ts";
import { commentCommands } from "./comment-commands.ts";
import { attachmentChips, attachmentName } from "./comment-attachments.svelte.ts";
import type { CommentAnchor, CommentsState, CommentThread } from "./comments.svelte.ts";
import type { Attachables } from "#lib/chat/attachables.ts";

/** A member of the workspace, as the comments name them. */
export interface CommentMember {
	id: string;
	name: string;
}

/** Where an attachment opens (a file in Files, a doc on its page); none where it cannot be opened from here. */
export type AttachmentHref = (attachment: CommentAttachment) => string | undefined;

/** Where a canvas opens what a comment attaches: a file in Files, a prototype on its page. */
export function canvasAttachmentHref(host: { fileUrl(path: string): string; fileHref?(path: string): string; prototypeHref?(blockId: string): string }): AttachmentHref {
	return (a) => (a.kind === "file" ? (host.fileHref?.(a.path) ?? host.fileUrl(a.path)) : a.kind === "block" && a.blockType === "prototype" ? host.prototypeHref?.(a.id) : undefined);
}

const FALLBACK: Record<CommentAttachment["kind"], string> = { file: "File", doc: "Doc", block: "Block" };

type CommentReaction = NonNullable<CommentItem["reactions"]>[number];

/** How each reaction a comment takes is drawn (`COMMENT_REACTIONS`), and named for its button. */
export const REACTION_LOOK: Record<CommentReactionId, { icon: IconName; label: string }> = {
	"thumbs-up": { icon: "thumbs-up", label: "Thumbs up" },
	heart: { icon: "heart", label: "Heart" },
	check: { icon: "check", label: "Done" },
	eyes: { icon: "eye", label: "Looking" },
};

/**
 * A comment's reactions as `CommentList` draws them: every one offered, in order, with how many gave it; the ones
 * nobody gave yet only where the reader may react (`offer`).
 */
export function commentReactions(given: readonly CommentReactionDto[] = [], offer = false): CommentReaction[] {
	return COMMENT_REACTIONS.flatMap((id) => {
		const r = given.find((g) => g.id === id);
		if (!r?.count && !offer) return [];
		return [{ id, ...REACTION_LOOK[id], count: r?.count ?? 0, mine: !!r?.mine }];
	});
}

/** The author of a comment whose account is gone. */
export const LEFT = "Someone who left";

/**
 * A thread's comments, oldest first, without the deleted ones. A member's name is their current one; the reader
 * (`me`) may delete their own. Each says its reactions; with `react`, the ones nobody gave yet too, to give.
 */
export function threadItems(thread: CommentThread, members: readonly CommentMember[] = [], me?: string, href: AttachmentHref = () => undefined, react = false): CommentItem[] {
	const names = new Map(members.map((m) => [m.id, m.name]));
	return thread.comments
		.filter((c) => !c.deleted)
		.map((c): CommentItem => ({
			id: c.id,
			author: (c.author && (names.get(c.author.id) ?? c.author.name)) || LEFT,
			when: relativeTime(c.createdAt),
			text: c.body,
			edited: !!c.editedAt,
			removable: !!me && c.author?.id === me,
			state: thread.resolved ? "resolved" : "open",
			replies: [],
			attachments: attachmentChips(c.attachments as CommentAttachment[], (a) => attachmentName(a, FALLBACK[a.kind]), href),
			reactions: commentReactions(c.reactions, react),
		}));
}

/** The people `@` offers in a comment: everyone but the reader. */
export function commentMentions(members: readonly CommentMember[], me?: string): CommentMention[] {
	return members.filter((m) => m.id !== me && m.name.trim()).map((m) => ({ id: m.id, label: m.name, handle: mentionHandle(m.name) }));
}

/** The answer box's attachments, kept under `key`: what it attaches, and files and drops to attach more. */
function fieldFiles(state: CommentsState, key: string, self?: string, things?: CommentThings) {
	const files = state.filesOf(key, self);
	const attachFind = things
		? {
				place: things.place,
				items: things.items,
				onpick: (id: string) => {
					const ref = things.refOf(id);
					if (ref) files.addRefs([ref]);
				},
			}
		: null;
	const onscreenshot = canCaptureScreen()
		? () =>
				void captureScreen()
					.catch(() => null)
					.then((shot) => shot && files.addFiles([shot]))
		: undefined;
	return {
		onscreenshot,
		attachFind,
		/**
		 * Read when the field draws, not here: the list is made the first time a thread is drawn, and Svelte does not
		 * follow state made in the reaction that reads it, so a value taken here would never change.
		 */
		get attachments() {
			return files.items;
		},
		onfiles: (list: File[]) => files.addFiles(list),
		ondropdata: (data: DataTransfer) => files.drop(data),
		onremoveattachment: (id: string) => files.remove(id),
		/** Long pasted text goes in as a file: at the person's threshold, or past what a comment may hold. */
		pasteText: pasteTextRule(COMMENT_BODY_MAX),
	};
}

interface ThreadOptions {
	members?: readonly CommentMember[];
	me?: string;
	href?: AttachmentHref;
	/** The block commented on: it does not attach to its own comment. */
	self?: string;
	/** The workspace's things `@` and the paperclip's search offer, besides the people. */
	things?: CommentThings;
}

/** What a comment's `@` and search offer from the workspace (`attachables`), and the heading they go under. */
export type CommentThings = Attachables & { place: string };

/** `rest` with the answer box's props, its `attachments` getter kept (a spread would read it once). */
function withField<F extends object, R extends object>(field: F | null, rest: R): R & Partial<F> {
	return field ? Object.defineProperties(rest, Object.getOwnPropertyDescriptors(field)) : rest;
}

/** The props of `CommentThread` for an existing thread: its comments, its answer box, Resolve and Delete. */
export function threadProps(state: CommentsState, thread: CommentThread, opts: ThreadOptions & { canWrite: boolean }) {
	const field = opts.canWrite ? fieldFiles(state, thread.id, opts.self, opts.things) : null;
	const onresolve = (resolved: boolean) => void state.setResolved(thread.id, resolved);
	return withField(field, {
		commands: field ? commentCommands({ screenshot: field.onscreenshot, resolved: thread.resolved, onresolve }) : [],
		comments: threadItems(thread, opts.members, opts.me, opts.href),
		resolved: thread.resolved,
		resolvedBy: thread.resolvedBy?.name,
		canWrite: opts.canWrite,
		mentions: commentMentions(opts.members ?? [], opts.me),
		draft: state.drafts[thread.id] ?? "",
		busy: state.busy?.endsWith(thread.id) ?? false,
		ondraft: (text: string) => (state.drafts = { ...state.drafts, [thread.id]: text }),
		onreply: () => void state.reply(thread.id),
		onresolve,
		ondelete: (id: string) => void state.remove(id),
	});
}

/** The props of `CommentThread` for a thread being started at `anchor`; its draft is kept under `key`. */
export function newThreadProps(state: CommentsState, key: string, anchor: () => CommentAnchor, opts: ThreadOptions & { quote?: string; onstarted?: () => void }) {
	const field = fieldFiles(state, key, opts.self, opts.things);
	return withField(field, {
		commands: commentCommands({ screenshot: field.onscreenshot }),
		comments: [],
		quote: opts.quote,
		canWrite: true,
		mentions: commentMentions(opts.members ?? [], opts.me),
		draft: state.drafts[key] ?? "",
		busy: state.busy === `start:${key}`,
		ondraft: (text: string) => (state.drafts = { ...state.drafts, [key]: text }),
		onreply: () =>
			void state.startThread(anchor(), key).then((ok) => {
				if (ok) opts.onstarted?.();
			}),
	});
}
