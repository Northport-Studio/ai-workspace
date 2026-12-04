import type { RepoIssue } from "@yard/shared/contract";
import type { Env } from "../../env.ts";
import { githubRest } from "./rest.ts";

/** The most issues a repository page lists. */
export const ISSUES_LISTED = 50;

interface GithubIssue {
	number: number;
	html_url: string;
	title: string;
	user?: { login?: string } | null;
	labels?: (string | { name?: string; color?: string })[];
	updated_at: string;
	/** Set on a pull request: GitHub lists those among the issues too. */
	pull_request?: unknown;
}

/** A repository's open issues, newest first, without its pull requests. */
export async function listOpenIssues(env: Env, token: string, fullName: string): Promise<RepoIssue[]> {
	const found = await githubRest<GithubIssue[]>(env, `/repos/${fullName}/issues`, { token, query: { state: "open", sort: "updated", direction: "desc", per_page: 100 } });
	return found
		.filter((issue) => !issue.pull_request)
		.slice(0, ISSUES_LISTED)
		.map((issue) => ({
			number: issue.number,
			title: issue.title,
			url: issue.html_url,
			author: issue.user?.login ?? null,
			labels: (issue.labels ?? []).flatMap((label) => (typeof label === "string" ? [{ name: label, color: "" }] : label.name ? [{ name: label.name, color: label.color ?? "" }] : [])),
			updatedAt: issue.updated_at,
		}));
}
