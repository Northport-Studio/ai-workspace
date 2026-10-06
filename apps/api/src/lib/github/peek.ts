import type { GithubRef } from "@yard/shared";
import { githubUrlOf } from "@yard/shared";
import type { GithubPeek } from "@yard/shared/contract";
import type { Env } from "../../env.ts";
import { githubRest } from "./rest.ts";

interface GithubPullFull {
	number: number;
	html_url: string;
	title: string;
	state: "open" | "closed";
	draft?: boolean;
	merged_at?: string | null;
	user?: { login: string } | null;
	head: { ref: string };
	base: { ref: string };
	additions?: number;
	deletions?: number;
	comments?: number;
	updated_at: string;
}

interface GithubIssue {
	number: number;
	html_url: string;
	title: string;
	state: "open" | "closed";
	user?: { login: string } | null;
	labels?: (string | { name?: string })[];
	comments: number;
	updated_at: string;
	pull_request?: unknown;
}

interface GithubCommit {
	sha: string;
	html_url: string;
	commit: { message: string; author?: { name?: string; date?: string } | null };
	author?: { login: string } | null;
}

/** What GitHub says about a pull request, an issue or a commit. Files and repositories are answered by the caller. */
export async function peekGithub(env: Env, token: string | null, ref: Extract<GithubRef, { kind: "pull" | "issue" | "commit" }>): Promise<GithubPeek> {
	const auth = token ? { token } : {};
	if (ref.kind === "pull") {
		const p = await githubRest<GithubPullFull>(env, `/repos/${ref.fullName}/pulls/${ref.number}`, auth);
		return { kind: "pull", url: p.html_url, fullName: ref.fullName, number: p.number, title: p.title, state: p.merged_at ? "merged" : p.state, draft: !!p.draft, author: p.user?.login ?? null, headRef: p.head.ref, baseRef: p.base.ref, additions: p.additions ?? null, deletions: p.deletions ?? null, comments: p.comments ?? null, updatedAt: p.updated_at };
	}
	if (ref.kind === "issue") {
		const i = await githubRest<GithubIssue>(env, `/repos/${ref.fullName}/issues/${ref.number}`, auth);
		// GitHub answers `/issues/<n>` for a pull request too: the card is the pull request's then.
		if (i.pull_request) return peekGithub(env, token, { kind: "pull", fullName: ref.fullName, number: ref.number });
		return { kind: "issue", url: i.html_url, fullName: ref.fullName, number: i.number, title: i.title, state: i.state, author: i.user?.login ?? null, labels: (i.labels ?? []).map((l) => (typeof l === "string" ? l : (l.name ?? ""))).filter(Boolean), comments: i.comments, updatedAt: i.updated_at };
	}
	const commit = ref as Extract<GithubRef, { kind: "commit" }>;
	const c = await githubRest<GithubCommit>(env, `/repos/${commit.fullName}/commits/${commit.sha}`, auth);
	return { kind: "commit", url: c.html_url || githubUrlOf(commit), fullName: ref.fullName, sha: c.sha, message: c.commit.message, author: c.author?.login ?? c.commit.author?.name ?? null, date: c.commit.author?.date ?? null };
}
