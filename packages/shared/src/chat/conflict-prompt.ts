/** What "Resolve with the agent" needs to say. */
export interface ConflictPromptInput {
	/** The worktree's directory in the project: the repository's slug. */
	dir: string;
	/** The project's branch, `yard/<slug>`. */
	branch: string;
	/** What it is merged with, as git names it: `origin/main`. */
	base: string;
	/** Files known to conflict (from the preview, or from a merge left half done). May be empty. */
	files: string[];
	/** A merge is already half done in the worktree: it is finished, not started again. */
	inProgress?: boolean;
}

/** The message's first sentence, read back: the scripted test agent takes the base (2) and the worktree (3) from it. */
export const CONFLICT_PROMPT = /^Resolve the merge conflicts between `([^`]+)` and `([^`]+)` in the worktree `([^`]+)\/`\./m;

/**
 * The message "Resolve with the agent" sends for a worktree whose branch conflicts with its base. The base was
 * fetched just before, so `origin/<base>` is current. The agent merges (never rebases: the branch has a pull
 * request and is not force-pushed), resolves, commits, and stops there; a person pushes.
 */
export function buildConflictPrompt(input: ConflictPromptInput): string {
	const files = input.files.slice(0, 40);
	const list = files.length ? `\n\nFiles known to conflict:\n\n${files.map((file) => `- \`${file}\``).join("\n")}${input.files.length > files.length ? `\n- … and ${input.files.length - files.length} more` : ""}` : "";
	const start = input.inProgress
		? `A merge of \`${input.base}\` is already half done in \`${input.dir}/\`. Do not start another one: run \`git status\` there and finish this one.`
		: `In \`${input.dir}/\`, run \`git merge ${input.base}\`. It was fetched a moment ago; do not rebase and do not reset.`;
	return `Resolve the merge conflicts between \`${input.branch}\` and \`${input.base}\` in the worktree \`${input.dir}/\`.${list}

1. ${start}
2. For every conflicted file (\`git diff --name-only --diff-filter=U\`), read the whole file, not only the markers, and understand what each side wanted. Keep both intentions; when they cannot both hold, keep what the base branch does and re-apply this branch's change on top of it.
3. Do not merge generated files by hand (lockfiles, generated clients, snapshots, migrations' metadata): take the base branch's version and run the command that generates them.
   Numbered migrations that both sides added (Drizzle's \`NNNN_*.sql\` with \`meta/_journal.json\` and the snapshots, or another tool's numbered files): keep the base branch's migrations and journal as they are, delete this branch's generated migration (and its snapshot), and generate it again with the repository's command (for example \`bun run db:generate\`), so it gets the next number after the base's.
4. Leave no conflict markers. Run the repository's fast checks (type check, unit tests, linters) and the tests that cover the conflicted files, and fix what the merge broke. Leave whole slow suites (browser, end-to-end) to the pull request's checks unless the repository's guide asks for them.
5. \`git add\` the resolved files and finish the merge with \`git commit --no-edit\`. No attribution lines in the message.
6. Do not push and do not open a pull request. When the tree is clean, say in one or two sentences what conflicted and how you resolved it, and that it is ready to push.

If a conflict needs a decision only a person can make, ask instead of guessing.`;
}
