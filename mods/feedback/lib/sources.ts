/** The Feedback page's source filter: what people sent, and the follow-ups closed projects left. */
import type { components } from "@yard/shared/client";

type FeedbackEntry = components["schemas"]["FeedbackEntry"];

/** Where the entries the list shows come from: what people sent, the follow-ups closed projects left, or both. */
export type FeedbackSourceFilter = "all" | "feedback" | "follow-ups";

/** How many entries come from each source: "Feedback 4", "Follow-ups 2", "All 6". */
export function countSources(entries: Pick<FeedbackEntry, "source">[]): Record<FeedbackSourceFilter, number> {
	const counts = { all: 0, feedback: 0, "follow-ups": 0 };
	for (const e of entries) {
		counts.all++;
		counts[e.source === "project" ? "follow-ups" : "feedback"]++;
	}
	return counts;
}

/** Whether an entry passes the source filter. Follow-ups are the entries a closed project's report left (`source: project`). */
export const fromSource = (e: Pick<FeedbackEntry, "source">, source: FeedbackSourceFilter): boolean => source === "all" || (source === "follow-ups") === (e.source === "project");
