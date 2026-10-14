/**
 * "New project from this" on a repo block's pull requests and branches: which
 * intents a row offers, and the instructions and flow each one fills the
 * Create project dialog with. The person can change both there.
 */

/** What the new project is for. */
/** `branch` only sets the project up on that branch: no instructions, and no agent starts. */
export type ProjectIntent = "work" | "conflicts" | "checks" | "review" | "branch";

/** Where a new project starts: a branch of the repository, or an open pull request (its own head branch). */
export interface ProjectSource {
	repoId: string;
	/** The repository's name, as the block shows it (`acme/atlas`). */
	repo: string;
	/** The branch: the pull request's head branch, or the branch picked from the list. */
	branch: string;
	pull?: { number: number; title: string; base: string };
}

export const INTENT_LABELS: Record<ProjectIntent, string> = {
	work: "Work on it",
	conflicts: "Fix conflicts",
	checks: "Fix review comments / CI",
	review: "Review",
	branch: "Only create the branch",
};

/** The intents a row offers. A branch has no conflicts, review comments or checks of its own to fix. */
export function intentsFor(source: Pick<ProjectSource, "pull">): { id: ProjectIntent; label: string }[] {
	const ids: ProjectIntent[] = source.pull ? ["work", "conflicts", "checks", "review", "branch"] : ["work", "review", "branch"];
	// A pull request's project works on its own branch: nothing new is created, it is only checked out.
	return ids.map((id) => ({ id, label: id === "branch" && source.pull ? "Only check it out" : INTENT_LABELS[id] }));
}

/** The default instructions and flow for an intent. Work on it writes a spec first; the others are a direct job. */
export function projectRequest(source: ProjectSource, intent: ProjectIntent): { instructions: string; flow: "spec" | "direct"; idle?: boolean } {
	const { pull } = source;
	const what = pull ? `pull request #${pull.number} “${pull.title}” of ${source.repo} (branch ${source.branch}, into ${pull.base})` : `the branch ${source.branch} of ${source.repo}`;
	switch (intent) {
		case "branch":
			return { flow: "spec", instructions: "", idle: true };
		case "work":
			return { flow: "spec", instructions: pull ? `Continue the work on ${what}. Read what it changes so far and its description, then finish it.` : `Continue the work on ${what}. Read what it changes against the default branch, then finish it.` };
		case "conflicts":
			return {
				flow: "direct",
				instructions: `Fix the merge conflicts of ${what}: merge origin/${pull?.base ?? "main"} into it, resolve every conflict keeping the intent of both sides, run the tests, and commit the merge.`,
			};
		case "checks":
			return {
				flow: "direct",
				instructions: `Address the review comments and failing checks on ${what}. The \`gh\` CLI is not available to you, so the review comments and failing checks are the ones listed below; fix each one, and run the tests.\n\nReview comments and failing checks:\n- `,
			};
		case "review":
			return {
				flow: "direct",
				instructions: `Review ${what}. Read the diff${pull ? ` against ${pull.base}` : ""} and report bugs, risky changes and missing tests, each with the file and line. Do not change any code.`,
			};
	}
}
