/**
 * One comment thread as `CommentThread` draws it, for every place that shows `CommentsState`'s threads (a canvas
 * block's popover, the spec beside a project's canvas): the comments mapped to `CommentItem`, and the drafts, reply,
 * resolve and delete wired to the state. `threadProps` and `newThreadProps` are spread on a `CommentThread`.
 */
import { mentionHandle, type CommentItem, type CommentMention } from "@yard/shared/ui";
import { relativeTime } from "#lib/workspace/time.ts";
import type { CommentAnchor, CommentsState, CommentThread } from "./comments.svelte.ts";

/** A member of the workspace, as the comments name them. */
export interface CommentMember {
	id: string;
	name: string;
}

/** The author of a comment whose account is gone. */
export const LEFT = "Someone who left";

/**
 * A thread's comments, oldest first, without the deleted ones. A member's name is their current one; the reader
 * (`me`) may delete their own.
 */
export function threadItems(thread: CommentThread, members: readonly CommentMember[] = [], me?: string): CommentItem[] {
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
			attachments: [],
		}));
}

/** The people `@` offers in a comment: everyone but the reader. */
export function commentMentions(members: readonly CommentMember[], me?: string): CommentMention[] {
	return members.filter((m) => m.id !== me && m.name.trim()).map((m) => ({ id: m.id, label: m.name, handle: mentionHandle(m.name) }));
}

/** The props of `CommentThread` for an existing thread: its comments, its answer box, Resolve and Delete. */
export function threadProps(state: CommentsState, thread: CommentThread, opts: { members?: readonly CommentMember[]; me?: string; canWrite: boolean }) {
	return {
		comments: threadItems(thread, opts.members, opts.me),
		resolved: thread.resolved,
		resolvedBy: thread.resolvedBy?.name,
		canWrite: opts.canWrite,
		mentions: commentMentions(opts.members ?? [], opts.me),
		draft: state.drafts[thread.id] ?? "",
		busy: state.busy?.endsWith(thread.id) ?? false,
		ondraft: (text: string) => (state.drafts = { ...state.drafts, [thread.id]: text }),
		onreply: () => void state.reply(thread.id),
		onresolve: (resolved: boolean) => void state.setResolved(thread.id, resolved),
		ondelete: (id: string) => void state.remove(id),
	};
}

/** The props of `CommentThread` for a thread being started at `anchor`; its draft is kept under `key`. */
export function newThreadProps(state: CommentsState, key: string, anchor: () => CommentAnchor, opts: { members?: readonly CommentMember[]; me?: string; quote?: string; onstarted?: () => void }) {
	return {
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
	};
}
