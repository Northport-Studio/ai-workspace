/**
 * Drizzle's `meta/_journal.json`: the fold's proof is that each new entry names a migration this pull request adds.
 */
import type { ReviewMeaning, ReviewProof } from "@yard/shared/contract";

export const JOURNAL = /(^|\/)drizzle\/meta\/_journal\.json$/;

interface Journal {
	entries?: { tag?: string }[];
}

export function readJournal(path: string, before: string | null, after: string | null, addedPaths: string[]): { meaning: Extract<ReviewMeaning, { type: "journal" }>; proof: ReviewProof; summary: string } | null {
	const parse = (t: string | null): Journal | null => {
		try {
			return t ? (JSON.parse(t) as Journal) : { entries: [] };
		} catch {
			return null;
		}
	};
	const a = parse(before);
	const b = parse(after);
	if (!a || !b) return null;
	const dir = path.replace(/meta\/_journal\.json$/, "");
	const old = new Set((a.entries ?? []).map((e) => e.tag));
	const fresh = (b.entries ?? []).filter((e) => e.tag && !old.has(e.tag)).map((e) => e.tag!);
	const gone = (a.entries ?? []).filter((e) => e.tag && !(b.entries ?? []).some((x) => x.tag === e.tag)).map((e) => e.tag!);
	const entries = fresh.map((tag) => ({ tag, inPullRequest: addedPaths.includes(`${dir}${tag}.sql`) }));
	const missing = entries.filter((e) => !e.inPullRequest).map((e) => e.tag);
	const holds = fresh.length > 0 && !missing.length && !gone.length;
	const proof: ReviewProof = holds
		? { rule: "Names the new migration", holds: true, detail: `The ${fresh.length === 1 ? "one new entry names" : `${fresh.length} new entries name`} ${fresh.join(", ")}, added in this pull request. It opens again by itself when an entry names anything else.` }
		: { rule: "Names the new migration", holds: false, detail: gone.length ? `Entries were removed: ${gone.join(", ")}.` : missing.length ? `${missing.join(", ")} has no SQL file in this pull request.` : "No new entry." };
	return { meaning: { type: "journal", entries }, proof, summary: `${fresh.length} new journal ${fresh.length === 1 ? "entry" : "entries"}${gone.length ? `, ${gone.length} removed` : ""}.` };
}
