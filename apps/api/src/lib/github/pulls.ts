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
