import { z } from "zod";
import { BlockId } from "../canvas/model.ts";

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
		/**
		 * Private content mode: `body` is empty here, and so is the thread's quoted passage. Both are on the workspace's
		 * runner, read over the direct session (`comment.read`).
		 */
		onRunner: z.boolean().optional(),
	})
	.meta({ id: "Comment" });
export type CommentDto = z.infer<typeof CommentDto>;

export const CommentThread = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		/** The project whose canvas or spec it is on; null on the workspace canvas. */
		containerId: z.string().nullable(),
		anchor: CommentAnchor,
		resolved: z.boolean(),
		resolvedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		comments: z.array(CommentDto),
	})
	.meta({ id: "CommentThread" });
export type CommentThread = z.infer<typeof CommentThread>;

const Body = z.string().trim().min(1).max(8000);
/**
 * Private content mode: instead of `body`, where the runner keeps it (`comment.stash` on the direct session; the
 * quoted passage goes there too). Exactly one of the two.
 */
const CommentRef = z.string().regex(/^cstash_[0-9a-z]{10,40}$/);
const oneOf = (b: { body?: string; ref?: string }) => !!b.body !== !!b.ref;
const ONE_OF = "A comment has a body, or a reference to one kept on the runner.";

/** `container`: the project (its slug) whose canvas or spec it is on; none for the workspace canvas. */
export const StartThreadBody = z.object({ container: z.string().max(80).optional(), anchor: CommentAnchor, body: Body.optional(), ref: CommentRef.optional() }).refine(oneOf, ONE_OF).meta({ id: "StartThreadBody" });
export const ReplyBody = z.object({ body: Body.optional(), ref: CommentRef.optional() }).refine(oneOf, ONE_OF).meta({ id: "ReplyBody" });
export const EditCommentBody = z.object({ body: Body.optional(), ref: CommentRef.optional() }).refine(oneOf, ONE_OF).meta({ id: "EditCommentBody" });

/** `@Name` and `@name@example.com` in a comment: who to tell. */
export function mentionsIn(text: string): string[] {
	// An address ends at a letter or digit: "@bob@x.com." means bob@x.com.
	return [...text.matchAll(/(^|\s)@([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+|[A-Za-zÀ-ÿ][\w-]*)/g)].map((m) => m[2]!.toLowerCase());
}
