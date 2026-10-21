/**
 * A goal's goal.md is a doc of its board, but it belongs to the goal: its page shows it (the Decisions tab), so doc
 * lists (the sidebar's Docs, the Docs page, the context picker, Home's recent) leave it out. It is known by the goal's
 * `docId`, never by its "…: goal" title, which can be renamed.
 */
import type { GoalDto } from "#lib/state/goals.svelte.ts";

/** The ids of the goals' own docs. */
export function goalDocIds(goals: readonly Pick<GoalDto, "docId">[] | null | undefined): Set<string> {
	return new Set((goals ?? []).flatMap((goal) => (goal.docId ? [goal.docId] : [])));
}

/** `docs` without the goals' own docs. */
export function withoutGoalDocs<T extends { id: string }>(docs: readonly T[], goals: readonly Pick<GoalDto, "docId">[] | null | undefined): T[] {
	const ids = goalDocIds(goals);
	return ids.size ? docs.filter((doc) => !ids.has(doc.id)) : [...docs];
}
