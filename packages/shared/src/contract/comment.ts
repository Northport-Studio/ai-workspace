import { z } from "zod";
import { BlockId, BlockPath, DocId, MAX_COMMENT_ATTACHMENTS, SheetId } from "../canvas/model.ts";

/** A file, doc or block a comment attaches: a prototype comment's attachment, as it goes over the wire. */
export const CommentAttachmentDto = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("file"), path: BlockPath.min(1), name: z.string().max(200).default("") }),
		z.object({ kind: z.literal("doc"), id: DocId, name: z.string().max(200).default("") }),
		z.object({ kind: z.literal("block"), id: BlockId, sheetId: SheetId.nullable().default(null), blockType: z.string().max(40).optional(), name: z.string().max(200).default("") }),
	])
	.meta({ id: "CommentAttachment" });
export type CommentAttachmentDto = z.infer<typeof CommentAttachmentDto>;

/**
 * Where a comment thread is. On a block of a canvas, or on a passage of a
 * document (a project's spec, or a note block): `from`/`to` are Yjs relative
 * positions (base64), which follow the text as it is edited, and `quote` is
 * the passage as it read, to find it again when the positions are gone.
 */
export const CommentAnchor = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("block"), blockId: BlockId }),
	z.object({
		kind: z.literal("text"),
		/** A project's spec, a note block, or a doc of the workspace (`docId`). */
		doc: z.enum(["spec", "note", "doc"]),
		/** The note block, for `doc: "note"`. */
		blockId: BlockId.optional(),
		/** The workspace doc, for `doc: "doc"`. */
		docId: DocId.optional(),
		from: z.string().max(200).optional(),
		to: z.string().max(200).optional(),
		quote: z.string().max(300),
	}),
	/**
	 * A line of a project's diff (the Changes tab): `repo` is the worktree's slug, `line` its number on the `side` the
	 * row shows (`new` for added and unchanged lines, `old` for removed ones), and `quote` the line as it read, so a
	 * comment whose line has changed since is listed as outdated instead of landing on another line.
	 */
	z.object({
		kind: z.literal("diff"),
		repo: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
		path: z.string().min(1).max(1000),
		line: z.number().int().min(1).max(10_000_000),
		side: z.enum(["old", "new"]),
		quote: z.string().max(300),
	}),
	/**
	 * Anything of the workspace (a task, a cycle, a file, a project, a calendar entry, a message): `ref` is its entity
	 * key (`entityKey`), `label` what it was called when the thread started.
	 */
	z.object({
		kind: z.literal("entity"),
		ref: z.string().min(3).max(600).regex(/^[a-z][a-z0-9-]*:.+$/),
		label: z.string().max(200).optional(),
	}),
	// Comments on any object (DM16): the thread's `objectId` says which; these say where in it.
	/** The object as a whole (an item, a run, a message, an automation). */
	z.object({ kind: z.literal("object") }),
	/** A rectangle of an image, a page of a PDF, or a canvas area, as fractions of its size (0–1). */
	z.object({ kind: z.literal("region"), x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1), page: z.number().int().min(1).optional() }),
	/**
	 * A prototype's frame (its screen), optionally a point on it (fractions): a pin; with `w` and `h`, the area from
	 * that corner. A prototype's comments also say the `round` they are of (and older ones a moment of it, `at`, in
	 * seconds).
	 */
	z.object({
		kind: z.literal("frame"),
		frameId: z.string().min(1).max(200),
		x: z.number().min(0).max(1).optional(),
		y: z.number().min(0).max(1).optional(),
		w: z.number().min(0).max(1).optional(),
		h: z.number().min(0).max(1).optional(),
		at: z.number().min(0).max(31_536_000).optional(),
		round: z.number().int().min(1).max(10_000).optional(),
	}),
	/** Lines of a file (in the project home, not a diff), with the first line as it read. */
	z.object({ kind: z.literal("line"), path: z.string().min(1).max(1000), line: z.number().int().min(1).max(10_000_000), endLine: z.number().int().min(1).max(10_000_000).optional(), quote: z.string().max(300).default("") }),
	/** A moment of a run's log or a recording, in seconds from its start; on a prototype, of which `round`. */
	z.object({ kind: z.literal("time"), at: z.number().min(0).max(31_536_000), end: z.number().min(0).max(31_536_000).optional(), round: z.number().int().min(1).max(10_000).optional() }),
	/** A cell of a table or sheet (0-based row and column), optionally a range to `rowEnd`/`colEnd`; `sheet` names the tab when there are several. */
	z.object({
		kind: z.literal("cell"),
		sheet: z.string().max(200).optional(),
		row: z.number().int().min(0).max(10_000_000),
		col: z.number().int().min(0).max(100_000),
		rowEnd: z.number().int().min(0).max(10_000_000).optional(),
		colEnd: z.number().int().min(0).max(100_000).optional(),
	}),
]);
/** The anchors that only make sense with an object (`objectId`). */
export const OBJECT_ANCHOR_KINDS = ["object", "region", "frame", "line", "time", "cell"] as const;
export type CommentAnchor = z.infer<typeof CommentAnchor>;

/** The reactions a comment may take (`thumbs-up`, …): what `POST /v1/comments/{id}/reactions` toggles. */
export const COMMENT_REACTIONS = ["thumbs-up", "heart", "check", "eyes"] as const;
export const CommentReactionId = z.enum(COMMENT_REACTIONS);
export type CommentReactionId = z.infer<typeof CommentReactionId>;

/**
 * One reaction on a comment: how many gave it, and whether the reader did. Live updates (`comment.thread`) go to
 * everyone, so there `mine` is false; the reader's own answer says it.
 */
export const CommentReactionDto = z.object({ id: CommentReactionId, count: z.number().int(), mine: z.boolean() }).meta({ id: "CommentReaction" });
export type CommentReactionDto = z.infer<typeof CommentReactionDto>;

export const CommentReactBody = z.object({ reaction: CommentReactionId }).meta({ id: "CommentReactBody" });
/** Mute a thread for yourself: its replies and mentions no longer notify you. */
export const CommentThreadMuteBody = z.object({ muted: z.boolean() }).meta({ id: "CommentThreadMuteBody" });

export const CommentDto = z
	.object({
		id: z.string(),
		author: z.object({ id: z.string(), name: z.string() }).nullable(),
		body: z.string(),
		createdAt: z.string(),
		editedAt: z.string().nullable(),
		deleted: z.boolean(),
		/** Files, docs and blocks it attaches, as a prototype's comments do. */
		attachments: z.array(CommentAttachmentDto).default([]),
		/** Its reactions, the ones someone gave (none: none given, or a writer that does not say). */
		reactions: z.array(CommentReactionDto).optional(),
	})
	.meta({ id: "Comment" });
export type CommentDto = z.infer<typeof CommentDto>;

/**
 * When a diff thread was last sent to the project's agent ("Send to <agent>"): who sent it, the agent as the chat named
 * it, and the chat and message it went into (the queued message keeps its id once its turn starts).
 */
export const CommentThreadSent = z
	.object({
		at: z.string(),
		by: z.object({ id: z.string(), name: z.string() }).nullable(),
		agent: z.string(),
		chatId: z.string().nullable(),
		messageId: z.string().nullable(),
	})
	.meta({ id: "CommentThreadSent" });
export type CommentThreadSent = z.infer<typeof CommentThreadSent>;

export const CommentThread = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		/** The project whose canvas or spec it is on; null on the workspace canvas. */
		containerId: z.string().nullable(),
		/** The object it is on (DM16); null for a thread from before, not backfilled yet. */
		objectId: z.string().nullable().optional(),
		anchor: CommentAnchor,
		resolved: z.boolean(),
		/** A person, or a project's agent that resolved it with `yard comments resolve` (`agent: true`, its name as it was then). */
		resolvedBy: z.object({ id: z.string(), name: z.string(), agent: z.boolean().optional() }).nullable(),
		createdAt: z.string(),
		comments: z.array(CommentDto),
		/** Last sent to the project's agent; null when it never was. */
		sent: CommentThreadSent.nullable(),
		/** The reader muted it (false in live updates, which go to everyone; none: not muted). */
		muted: z.boolean().optional(),
	})
	.meta({ id: "CommentThread" });
export type CommentThread = z.infer<typeof CommentThread>;

/** The most a comment may hold, in characters. A composer attaches longer pasted text as a file. */
export const COMMENT_BODY_MAX = 8000;
const Body = z.string().trim().min(1).max(COMMENT_BODY_MAX);
/** A comment's words and what it attaches: either may be left out, not both. */
const Said = { body: z.string().trim().max(COMMENT_BODY_MAX).default(""), attachments: z.array(CommentAttachmentDto).max(MAX_COMMENT_ATTACHMENTS).default([]) };
const saysSomething = (value: { body: string; attachments: unknown[] }) => value.body.length > 0 || value.attachments.length > 0;

/** `container`: the project (its slug) whose canvas or spec it is on; none for the workspace canvas. */
export const StartThreadBody = z
	.object({ container: z.string().max(80).optional(), anchor: CommentAnchor, ...Said })
	.refine(saysSomething, "a comment needs words or an attachment")
	.meta({ id: "StartThreadBody" });
/** A thread on an object (`POST /v1/objects/{id}/comments`): where in it, and the first comment. */
export const StartObjectThreadBody = z
	.object({ anchor: CommentAnchor.default({ kind: "object" }), ...Said })
	.refine(saysSomething, "a comment needs words or an attachment")
	.meta({ id: "StartObjectThreadBody" });
export const ReplyBody = z.object(Said).refine(saysSomething, "a comment needs words or an attachment").meta({ id: "ReplyBody" });
export const EditCommentBody = z.object({ body: Body }).meta({ id: "EditCommentBody" });

/** `@Name` and `@name@example.com` in a comment: who to tell. */
export function mentionsIn(text: string): string[] {
	// An address ends at a letter or digit: "@bob@x.com." means bob@x.com.
	return [...text.matchAll(/(^|\s)@([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+|[A-Za-zÀ-ÿ][\w-]*)/g)].map((m) => m[2]!.toLowerCase());
}
