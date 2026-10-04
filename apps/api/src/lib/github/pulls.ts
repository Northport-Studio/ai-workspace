import { RequestError } from "@yard/shared";
import type { PullRequest } from "@yard/shared/contract";
import type { z } from "zod";
import type { Env } from "../../env.ts";
import { GithubError, githubRest } from "./rest.ts";

interface GithubPull {
	number: number;
	html_url: string;
	title: string;
	state: "open" | "closed";
	draft?: boolean;
	merged_at?: string | null;
}

export type PullDto = z.infer<typeof PullRequest>;

const toPr = (p: GithubPull): PullDto => ({ number: p.number, url: p.html_url, title: p.title, state: p.merged_at ? "merged" : p.state, draft: !!p.draft });

/** The pull request for a branch: the open one if there is one, else the most recent. */
export async function findPull(env: Env, token: string, fullName: string, branch: string): Promise<PullDto | null> {
	const owner = fullName.split("/")[0];
	const pulls = await githubRest<GithubPull[]>(env, `/repos/${fullName}/pulls`, { token, query: { head: `${owner}:${branch}`, state: "all", per_page: 5 } });
	const found = pulls.find((p) => p.state === "open") ?? pulls[0];
	return found ? toPr(found) : null;
}

interface GithubPullDetail extends GithubPull {
	head: { ref: string; sha: string; repo: { full_name: string } | null };
	base: { ref: string };
	user?: { login?: string } | null;
	mergeable?: boolean | null;
	mergeable_state?: string;
	updated_at?: string;
}

/** One pull request as a project starts from it: its head branch, the branch it merges into, and whether it comes from a fork. */
export async function getPull(env: Env, token: string, fullName: string, number: number): Promise<{ number: number; url: string; title: string; state: "open" | "closed" | "merged"; branch: string; base: string; fork: boolean }> {
	const p = await githubRest<GithubPullDetail>(env, `/repos/${fullName}/pulls/${number}`, { token }).catch((err) => {
		if (err instanceof GithubError && err.githubStatus === 404) throw new RequestError(404, "pr_not_found", `${fullName} has no pull request #${number}.`);
		throw err;
	});
	return { ...toPr(p), branch: p.head.ref, base: p.base.ref, fork: p.head.repo?.full_name?.toLowerCase() !== fullName.toLowerCase() };
}

type CombinedChecks = "success" | "failure" | "pending" | null;

/** The checks (GitHub Actions and other apps) and commit statuses of a commit, as one state; null when it has none. */
async function checksOf(env: Env, token: string, fullName: string, sha: string): Promise<CombinedChecks> {
	const [runs, status] = await Promise.all([
		githubRest<{ check_runs: { status: string; conclusion: string | null }[] }>(env, `/repos/${fullName}/commits/${sha}/check-runs`, { token, query: { per_page: 100 } }).catch(() => ({ check_runs: [] })),
		githubRest<{ state: string; total_count: number }>(env, `/repos/${fullName}/commits/${sha}/status`, { token }).catch(() => ({ state: "pending", total_count: 0 })),
	]);
	const states: CombinedChecks[] = runs.check_runs.map((r) => (r.status !== "completed" ? "pending" : r.conclusion === "success" || r.conclusion === "neutral" || r.conclusion === "skipped" ? "success" : "failure"));
	if (status.total_count > 0) states.push(status.state === "success" ? "success" : status.state === "pending" ? "pending" : "failure");
	if (!states.length) return null;
	return states.includes("failure") ? "failure" : states.includes("pending") ? "pending" : "success";
}

/** How many open pull requests are looked at in detail (mergeable, checks): each costs three calls to GitHub. */
const DETAILED_PULLS = 30;

/**
 * The open pull requests of a repository, newest first, with what a project started from one needs: head and base
 * branch, author, whether it comes from a fork, whether it merges cleanly and how its checks went.
 */
export async function listOpenPulls(env: Env, token: string, fullName: string): Promise<{ number: number; title: string; url: string; branch: string; base: string; author: string | null; draft: boolean; fork: boolean; mergeable: Mergeable; checks: CombinedChecks; updatedAt: string }[]> {
	const pulls = await githubRest<GithubPullDetail[]>(env, `/repos/${fullName}/pulls`, { token, query: { state: "open", sort: "updated", direction: "desc", per_page: DETAILED_PULLS } });
	return Promise.all(
		pulls.map(async (p) => {
			// The list leaves out whether it can be merged: that is only on the pull request itself.
			const [detail, checks] = await Promise.all([githubRest<GithubPullDetail>(env, `/repos/${fullName}/pulls/${p.number}`, { token }).catch(() => p), checksOf(env, token, fullName, p.head.sha)]);
			return {
				number: p.number,
				title: p.title,
				url: p.html_url,
				branch: p.head.ref,
				base: p.base.ref,
				author: p.user?.login ?? null,
				draft: !!p.draft,
				fork: p.head.repo?.full_name?.toLowerCase() !== fullName.toLowerCase(),
				mergeable: toMergeable(detail),
				checks,
				updatedAt: p.updated_at ?? "",
			};
		}),
	);
}

/** Opens a pull request as the token's owner. If one already exists for the branch, that one is returned. */
export async function openPull(env: Env, token: string, input: { fullName: string; branch: string; base: string; title: string; body: string }): Promise<PullDto> {
	try {
		return toPr(await githubRest<GithubPull>(env, `/repos/${input.fullName}/pulls`, { method: "POST", token, body: { title: input.title, body: input.body, head: input.branch, base: input.base } }));
	} catch (err) {
		if (err instanceof GithubError && err.githubStatus === 422) {
			const existing = await findPull(env, token, input.fullName, input.branch);
			if (existing) return existing;
			throw new RequestError(409, "pr_not_possible", "GitHub could not open a pull request. Push the branch first and make sure it has commits.");
		}
		throw err;
	}
}

/** A pull request's description as it is on GitHub now. */
export async function pullBody(env: Env, token: string, fullName: string, number: number): Promise<string> {
	return (await githubRest<{ body?: string | null }>(env, `/repos/${fullName}/pulls/${number}`, { token })).body ?? "";
}

export async function setPullBody(env: Env, token: string, fullName: string, number: number, body: string): Promise<void> {
	await githubRest(env, `/repos/${fullName}/pulls/${number}`, { method: "PATCH", token, body: { body } });
}

const RELATED = /\n*<!-- yard:related -->[\s\S]*?<!-- \/yard:related -->\n*/;

/**
 * A description with its "Related pull requests" section set to `related` (or taken out when there are none).
 * The section sits between two markers, so it is replaced in place however the rest of the description was edited.
 */
export function withRelatedPulls(body: string, related: { fullName: string; number: number; url: string }[]): string {
	const section = related.length
		? `<!-- yard:related -->\n## Related pull requests\n\nPart of the same change, in other repositories:\n\n${related.map((r) => `- [${r.fullName}#${r.number}](${r.url})`).join("\n")}\n<!-- /yard:related -->`
		: "";
	if (RELATED.test(body)) return body.replace(RELATED, section ? `\n\n${section}\n\n` : "\n\n").trim();
	return section ? `${body.trim()}\n\n${section}`.trim() : body;
}

export type Mergeable = "mergeable" | "conflicting" | "unknown";

/** GitHub's own words for it: `mergeable` is null while it is still computing, and `dirty` is a conflict. */
export const toMergeable = (pull: { mergeable?: boolean | null; mergeable_state?: string }): Mergeable =>
	pull.mergeable === false || pull.mergeable_state === "dirty" ? "conflicting" : pull.mergeable === true ? "mergeable" : "unknown";

/**
 * Whether GitHub can merge the pull request into its base. GitHub computes this in the background after every
 * push, and answers `unknown` until it has: that is asked again once, after `retryMs`.
 */
export async function pullMergeable(env: Env, token: string, fullName: string, number: number, retryMs = 1500): Promise<Mergeable> {
	const ask = async () => toMergeable(await githubRest<{ mergeable?: boolean | null; mergeable_state?: string }>(env, `/repos/${fullName}/pulls/${number}`, { token }));
	const first = await ask();
	if (first !== "unknown" || retryMs <= 0) return first;
	await new Promise((resolve) => setTimeout(resolve, retryMs));
	return ask();
}

export async function mergePull(env: Env, token: string, fullName: string, number: number, method: "merge" | "squash" | "rebase"): Promise<void> {
	try {
		await githubRest(env, `/repos/${fullName}/pulls/${number}/merge`, { method: "PUT", token, body: { merge_method: method } });
	} catch (err) {
		if (err instanceof GithubError && (err.githubStatus === 405 || err.githubStatus === 409)) throw new RequestError(409, "pr_not_mergeable", err.message);
		throw err;
	}
}
