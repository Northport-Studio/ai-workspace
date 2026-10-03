/**
 * Undo and Redo across two histories: this session's own canvas steps (a Yjs undo stack, fine-grained, gone when the
 * canvas is closed) and the canvas's saved history (git commits, made in batches by the runner, kept for good).
 * Whichever happened last is taken back first, by timestamp.
 *
 * Commits this person made since the canvas was opened are not steps of their own: they are the runner saving this
 * session's steps (autosave, Save), and the reverts Undo itself made. The session's steps stand for them. Everything
 * else (an agent's edit, someone else's, what was saved before the canvas was opened) is undone by putting the canvas
 * back to the commit before it, as a new commit, so nothing in the history is lost.
 */

export interface TimelineCommit {
	sha: string;
	short: string;
	message: string;
	author: string;
	/** ISO date of the commit. */
	date: string;
}

export interface TimelineInput {
	/** When this session's newest undo step was made (ms); null when there is none. */
	localAt: number | null;
	/** The canvas's saved history, newest first. */
	commits: readonly TimelineCommit[];
	/** The name commits of this person are made under. */
	me: string;
	/** When this session's undo history began (ms). */
	since: number;
	/** Commits already undone in this session. */
	undone: ReadonlySet<string>;
}

export type NextUndo = { kind: "local" } | { kind: "git"; commit: TimelineCommit; to: TimelineCommit } | null;

/** Whether a commit is this session's own saving (or Undo's own revert): its steps are on the local stack. */
export function isOwnCommit(commit: TimelineCommit, me: string, since: number): boolean {
	return commit.author === me && Date.parse(commit.date) >= since;
}

/** The newest saved change Undo could take back, and the commit the canvas goes back to for it. */
export function gitCandidate(input: Omit<TimelineInput, "localAt">): { commit: TimelineCommit; to: TimelineCommit } | null {
	const { commits, me, since, undone } = input;
	for (let i = 0; i < commits.length - 1; i++) {
		const commit = commits[i]!;
		if (undone.has(commit.sha) || isOwnCommit(commit, me, since)) continue;
		// The first commit has nothing before it to go back to.
		return { commit, to: commits[i + 1]! };
	}
	return null;
}

/** What Undo takes back next: this session's newest step, or the newest saved change, whichever is later. */
export function nextUndo(input: TimelineInput): NextUndo {
	const git = gitCandidate(input);
	if (input.localAt === null) return git ? { kind: "git", ...git } : null;
	if (git && Date.parse(git.commit.date) > input.localAt) return { kind: "git", ...git };
	return { kind: "local" };
}
