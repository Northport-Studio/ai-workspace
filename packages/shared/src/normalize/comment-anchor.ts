/**
 * `comment_thread.anchor` → versioned anchor (`CommentAnchor`: block, text passage, diff line or entity). Comments
 * move to any object in DM16; the anchor's shape stays and gains `v`.
 */
import { CommentAnchor } from "../contract/comment.ts";
import { NormalizeError, parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "comment-anchor";

export type CommentAnchorV1 = V1<CommentAnchor>;

/** The column is not null: a missing anchor is unreadable. */
export function normalizeCommentAnchor(x: unknown): CommentAnchorV1 {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) throw new NormalizeError(SHAPE, "missing");
	return { v: 1, ...parseWith(SHAPE, CommentAnchor, body) };
}
