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
		doc: z.enum(["spec", "note"]),
		/** The note block, for `doc: "note"`. */
		blockId: BlockId.optional(),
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
	 * A place on a project's page (`pages/…`, the Pages tab): `sha` is the version it was made on (the history commit),
	 * `x`/`y` where it was pinned as 0–1 of the page's full width and height, `w`/`h` a dragged area, `selector` the
	 * element under it and `quote` the text selected there. A pin stays on its version.
	 */
	z.object({
		kind: z.literal("page"),
		path: z.string().min(1).max(512).regex(/^pages\/[^\0]+\.(html?|md)$/i),
		sha: z.string().regex(/^[0-9a-f]{7,64}$/).nullable(),
		x: z.number().min(0).max(1),
		y: z.number().min(0).max(1),
		w: z.number().min(0).max(1).optional(),
		h: z.number().min(0).max(1).optional(),
		selector: z.string().max(500).optional(),
		quote: z.string().max(300).optional(),
	}),
]);
export type CommentAnchor = z.infer<typeof CommentAnchor>;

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
		anchor: CommentAnchor,
		resolved: z.boolean(),
		/** A person, or a project's agent that resolved it with `yard comments resolve` (`agent: true`, its name as it was then). */
		resolvedBy: z.object({ id: z.string(), name: z.string(), agent: z.boolean().optional() }).nullable(),
		createdAt: z.string(),
		comments: z.array(CommentDto),
		/** Last sent to the project's agent; null when it never was. */
		sent: CommentThreadSent.nullable(),
	})
	.meta({ id: "CommentThread" });
export type CommentThread = z.infer<typeof CommentThread>;

const Body = z.string().trim().min(1).max(8000);
/** A comment's words and what it attaches: either may be left out, not both. */
const Said = { body: z.string().trim().max(8000).default(""), attachments: z.array(CommentAttachmentDto).max(MAX_COMMENT_ATTACHMENTS).default([]) };
const saysSomething = (value: { body: string; attachments: unknown[] }) => value.body.length > 0 || value.attachments.length > 0;

/** `container`: the project (its slug) whose canvas or spec it is on; none for the workspace canvas. */
export const StartThreadBody = z
	.object({ container: z.string().max(80).optional(), anchor: CommentAnchor, ...Said })
	.refine(saysSomething, "a comment needs words or an attachment")
	.meta({ id: "StartThreadBody" });
export const ReplyBody = z.object(Said).refine(saysSomething, "a comment needs words or an attachment").meta({ id: "ReplyBody" });
export const EditCommentBody = z.object({ body: Body }).meta({ id: "EditCommentBody" });

/** `@Name` and `@name@example.com` in a comment: who to tell. */
export function mentionsIn(text: string): string[] {
	// An address ends at a letter or digit: "@bob@x.com." means bob@x.com.
	return [...text.matchAll(/(^|\s)@([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+|[A-Za-zÀ-ÿ][\w-]*)/g)].map((m) => m[2]!.toLowerCase());
}
