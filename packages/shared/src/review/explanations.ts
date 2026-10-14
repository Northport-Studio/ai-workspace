/**
 * The agent's words for a review digest arrive as one fenced block in its reply (`json review-explanations`). Only
 * the schema's two fields are read, and only change ids the digest has are kept: nothing the agent writes can move,
 * fold, order or tick a change.
 */
import { ReviewExplanations, type ReviewDigest } from "../contract/review.ts";

const FENCE_RE = /```json[ \t]+review-explanations[ \t]*\n([\s\S]*?)\n```/;
const FENCE_ALL = /\n?```json[ \t]+review-explanations[ \t]*\n[\s\S]*?\n```/g;

export function parseReviewExplanations(text: string, digest: Pick<ReviewDigest, "changes">): ReviewExplanations | null {
	const m = FENCE_RE.exec(text);
	if (!m) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(m[1]!);
	} catch {
		return null;
	}
	const parsed = ReviewExplanations.safeParse(raw);
	if (!parsed.success) return null;
	const ids = new Set(digest.changes.map((c) => c.id));
	const whatChanged = parsed.data.whatChanged.map((b) => ({ text: b.text, changeIds: b.changeIds.filter((id) => ids.has(id)) })).filter((b) => b.changeIds.length > 0);
	const perChange = Object.fromEntries(Object.entries(parsed.data.perChange).filter(([id]) => ids.has(id)));
	if (!whatChanged.length && !Object.keys(perChange).length) return null;
	return { whatChanged, perChange };
}

/** The reply without the block: the chat shows the agent's sentence, not the JSON. */
export const stripReviewExplanations = (text: string): string => text.replace(FENCE_ALL, "").trim();
