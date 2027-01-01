/**
 * `container.review` → `item.review`: the diff reviewer's state (`ProjectReview`) and the diff hash it read
 * (`fingerprint`). A row without a fingerprint reads with `""`, so the next diff is read again.
 */
import { z } from "zod";
import { ProjectReview } from "../contract/agent.ts";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "review";

const Body = ProjectReview.extend({ fingerprint: z.string().default("") });
export type ItemReviewV1 = V1<z.infer<typeof Body>>;

/** Null stays null: not reviewed. */
export function normalizeReview(x: unknown): ItemReviewV1 | null {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return null;
	return { v: 1, ...parseWith(SHAPE, Body, body) };
}
