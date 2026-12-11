import { RequestError } from "@yard/shared";
import type { PullRequest, TestRun, TestRunFailure } from "@yard/shared/contract";
import { failureLine, testRunBaseText, testRunResult } from "@yard/shared/tests";
import type { z } from "zod";
import type { Env } from "../../env.ts";
import { GithubError, githubGraphql, githubRest } from "./rest.ts";

interface GithubPull {
	number: number;
	node_id?: string;
	html_url: string;
	title: string;
	state: "open" | "closed";
	draft?: boolean;
	merged_at?: string | null;
}

export type PullDto = z.infer<typeof PullRequest>;

const toPr = (p: GithubPull): PullDto => ({ number: p.number, url: p.html_url, title: p.title, state: p.merged_at ? "merged" : p.state, draft: !!p.draft });

/**
 * The pull request for a branch: the open one if there is one, else the most recent. `head` is the branch, or
 * `<fork owner>:<branch>` for one pushed to a fork of `fullName` (git refuses `:` in a branch name).
 */
export async function findPull(env: Env, token: string, fullName: string, head: string): Promise<PullDto | null> {
	const qualified = head.includes(":") ? head : `${fullName.split("/")[0]}:${head}`;
	const pulls = await githubRest<GithubPull[]>(env, `/repos/${fullName}/pulls`, { token, query: { head: qualified, state: "all", per_page: 5 } });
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

/** How many open pull requests are listed. */
const LISTED_PULLS = 30;

/**
 * The open pull requests with whether each merges and how its checks went, in one GraphQL query: GitHub's own rollup
 * of check runs and commit statuses (`statusCheckRollup`) on the head commit. It costs one point of the token's GraphQL
 * budget, where REST took 1 + 3 calls per pull request (the pull request, its check runs, its statuses) of its REST one.
 */
const OPEN_PULLS = `query($owner: String!, $name: String!, $first: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number title url headRefName baseRefName isDraft isCrossRepository mergeable updatedAt
        author { login }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

interface GraphqlPull {
	number: number;
	title: string;
	url: string;
	headRefName: string;
	baseRefName: string;
	isDraft: boolean;
	isCrossRepository: boolean;
	mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
	updatedAt: string;
	author: { login: string } | null;
	commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] };
}

/** GitHub's rollup state as one word: `EXPECTED` is a required check not reported yet. */
export const rollupChecks = (state: string | null | undefined): CombinedChecks =>
	!state ? null : state === "SUCCESS" ? "success" : state === "PENDING" || state === "EXPECTED" ? "pending" : "failure";

export type OpenPull = { number: number; title: string; url: string; branch: string; base: string; author: string | null; draft: boolean; fork: boolean; mergeable: Mergeable; checks: CombinedChecks; updatedAt: string };

/**
 * The open pull requests of a repository, newest first, with what a project started from one needs: head and base
 * branch, author, whether it comes from a fork, whether it merges cleanly and how its checks went.
 */
export async function listOpenPulls(env: Env, token: string, fullName: string): Promise<OpenPull[]> {
	const [owner, name] = fullName.split("/");
	const data = await githubGraphql<{ repository: { pullRequests: { nodes: GraphqlPull[] } } | null }>(env, token, OPEN_PULLS, { owner, name, first: LISTED_PULLS }).catch((err) => {
		if (err instanceof GithubError && err.githubStatus === 404) throw new RequestError(404, "repo_not_found", `${fullName} was not found on GitHub.`);
		throw err;
	});
	return (data.repository?.pullRequests.nodes ?? []).map((p) => ({
		number: p.number,
		title: p.title,
		url: p.url,
		branch: p.headRefName,
		base: p.baseRefName,
		author: p.author?.login ?? null,
		draft: p.isDraft,
		fork: p.isCrossRepository,
		mergeable: p.mergeable === "MERGEABLE" ? "mergeable" : p.mergeable === "CONFLICTING" ? "conflicting" : "unknown",
		checks: rollupChecks(p.commits.nodes[0]?.commit.statusCheckRollup?.state),
		updatedAt: p.updatedAt,
	}));
}

/**
 * Opens a pull request as the token's owner, as a draft when `draft` (spec criteria are still open). If one already
 * exists for the branch, that one is returned. `branch` is `<fork owner>:<branch>` for a fork's contribution to
 * `fullName` (`pullHead`).
 */
export async function openPull(env: Env, token: string, input: { fullName: string; branch: string; base: string; title: string; body: string; draft?: boolean }): Promise<PullDto> {
	try {
		return toPr(await githubRest<GithubPull>(env, `/repos/${input.fullName}/pulls`, { method: "POST", token, body: { title: input.title, body: input.body, head: input.branch, base: input.base, ...(input.draft ? { draft: true } : {}) } }));
	} catch (err) {
		if (err instanceof GithubError && err.githubStatus === 422) {
			const existing = await findPull(env, token, input.fullName, input.branch);
			if (existing) return existing;
			// GitHub's reason ("No commits between main and …", "A pull request already exists for …") goes with it.
			const said = ` GitHub said: ${err.message}`;
			if (input.branch.includes(":")) throw new RequestError(409, "pr_not_possible", `GitHub could not open a pull request on ${input.fullName}. Push the branch to your fork first, make sure it has commits, and that ${input.fullName} has a branch ${input.base}.${said}`);
			throw new RequestError(409, "pr_not_possible", `GitHub could not open a pull request. Push the branch first and make sure it has commits.${said}`);
		}
		throw err;
	}
}

/** A pull request's description as it is on GitHub now. */
export async function pullBody(env: Env, token: string, fullName: string, number: number): Promise<string> {
	return (await githubRest<{ body?: string | null }>(env, `/repos/${fullName}/pulls/${number}`, { token })).body ?? "";
}

/** Changes a pull request's title or what it merges into: a follow-up's `[n/m]`, and its base once the one before merged. */
export async function updatePull(env: Env, token: string, fullName: string, number: number, change: { title?: string; base?: string }): Promise<void> {
	await githubRest(env, `/repos/${fullName}/pulls/${number}`, { method: "PATCH", token, body: change });
}

export async function setPullBody(env: Env, token: string, fullName: string, number: number, body: string): Promise<void> {
	await githubRest(env, `/repos/${fullName}/pulls/${number}`, { method: "PATCH", token, body: { body } });
}

/**
 * Takes a draft pull request out of draft ("Ready for review"). GitHub's REST API cannot: it is the
 * `markPullRequestReadyForReview` mutation, on the pull request's node id.
 */
export async function markPullReady(env: Env, token: string, fullName: string, number: number): Promise<void> {
	const pull = await githubRest<GithubPull>(env, `/repos/${fullName}/pulls/${number}`, { token });
	if (!pull.draft) return;
	if (!pull.node_id) throw new RequestError(502, "github_error", `GitHub did not say which pull request ${fullName}#${number} is.`);
	await githubGraphql(env, token, "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }", { id: pull.node_id });
}

const CRITERIA = /\n*<!-- yard:criteria -->[\s\S]*?<!-- \/yard:criteria -->\n*/;

/** An open criterion as a pull request lists it. */
type ListedCriterion = { text: string; reason?: string | null; priority?: "must" | "should" | "nice" };
const PRIORITY_WORD = { must: "must", should: "should", nice: "nice to have" } as const;
const checklist = (items: ListedCriterion[], withPriority = false) => items.map((c) => `- [ ] ${c.text}${withPriority && c.priority ? ` (${PRIORITY_WORD[c.priority]})` : ""}${c.reason ? `\n  - Open: ${c.reason}` : ""}`).join("\n");

/**
 * A description that starts with an "Open criteria" checklist of `open` (with each one's reason), then the criteria
 * someone skipped (with theirs), or without the section when there are neither. The section sits between two markers
 * at the top, so it is replaced in place however people edited the rest.
 * `ranked`: the spec ranks its criteria. Then only open must-haves keep it a draft ("Open must-haves"); open shoulds
 * and nice-to-haves are listed under "Still open", with their priority, and hold nothing up.
 */
export function withOpenCriteria(body: string, open: ListedCriterion[], skipped: { text: string; reason?: string | null }[] = [], ranked = false): string {
	const musts = ranked ? open.filter((c) => (c.priority ?? "must") === "must") : open;
	const rest = ranked ? open.filter((c) => (c.priority ?? "must") !== "must") : [];
	const parts = [
		musts.length
			? ranked
				? `## Open must-haves\n\nThis pull request is a draft until these must-haves of the spec are ticked, or accepted as they are:\n\n${checklist(musts)}`
				: `## Open criteria\n\nThis pull request is a draft until these acceptance criteria of the spec are ticked, or accepted as they are:\n\n${checklist(musts)}`
			: "",
		rest.length ? `## Still open\n\nThese acceptance criteria of the spec are not met yet. They are shoulds and nice-to-haves: they do not hold up merging.\n\n${checklist(rest, true)}` : "",
		skipped.length ? `## Skipped criteria\n\nThese acceptance criteria of the spec were skipped: they are not met, and do not hold up merging.\n\n${skipped.map((c) => `- ${c.text}${c.reason ? `\n  - Skipped: ${c.reason}` : ""}`).join("\n")}` : "",
	].filter(Boolean);
	const section = parts.length ? `<!-- yard:criteria -->\n${parts.join("\n\n")}\n<!-- /yard:criteria -->` : "";
	const kept = body.replace(CRITERIA, "\n\n").trim();
	return section ? `${section}\n\n${kept}`.trim() : kept;
}

const BASE_RESULTS = /\n*<!-- yard:tests -->[\s\S]*?<!-- \/yard:tests -->\n*/;
/** How many failures of each kind a run lists; the rest are counted. */
const FAILURES_LISTED = 10;

const failureList = (label: string, failures: TestRunFailure[]): string =>
	failures.length
		? `\n  - ${label}: ${failures
				.slice(0, FAILURES_LISTED)
				.map((f) => `\`${failureLine(f).replace(/`/g, "'")}\``)
				.join(", ")}${failures.length > FAILURES_LISTED ? `, and ${failures.length - FAILURES_LISTED} more` : ""}`
		: "";

/**
 * A description with its "Failing test runs" section set to `runs`: the agent's runs in the repository that failed, each
 * with what its check on the base branch said (`TestRun.base`: which failures are new, which fail there too), or that
 * nobody checked. Taken out when there are none. The section sits between two markers, so it is replaced in place
 * however the rest of the description was edited, and goes before the related pull requests.
 */
export function withBaseResults(body: string, runs: TestRun[], now = Date.now()): string {
	const lines = runs.map((r) => {
		const base = testRunBaseText(r);
		const where = r.dir ? ` in \`${r.dir}\`` : "";
		const failures = r.base?.state === "checked" ? `${failureList("New", r.base.new)}${failureList(`Also on \`${r.base.branch}\``, r.base.alsoOnBase)}` : failureList("Failing", r.failures);
		return `- \`${r.command.replace(/`/g, "'").slice(0, 200)}\`${where}: ${testRunResult(r, now)}.${base ? ` ${base}.` : ""}${failures}`;
	});
	const section = lines.length
		? `<!-- yard:tests -->\n## Failing test runs\n\nThe agent's last run of each test command here that failed, and whether its failures fail on the base branch too:\n\n${lines.join("\n")}\n<!-- /yard:tests -->`
		: "";
	if (BASE_RESULTS.test(body)) return body.replace(BASE_RESULTS, section ? `\n\n${section}\n\n` : "\n\n").trim();
	if (!section) return body;
	const related = body.search(RELATED);
	return related >= 0 ? `${body.slice(0, related).trim()}\n\n${section}\n\n${body.slice(related).trim()}`.trim() : `${body.trim()}\n\n${section}`.trim();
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
async function pullMergeable(env: Env, token: string, fullName: string, number: number, retryMs = 1500): Promise<Mergeable> {
	return (await pullMergeability(env, token, fullName, number, retryMs)).mergeable;
}

/** `pullMergeable`, with the base commit GitHub worked it out against (null when it did not say). */
export async function pullMergeability(env: Env, token: string, fullName: string, number: number, retryMs = 1500): Promise<{ mergeable: Mergeable; baseSha: string | null }> {
	const ask = async () => {
		const p = await githubRest<{ mergeable?: boolean | null; mergeable_state?: string; base?: { sha?: string } }>(env, `/repos/${fullName}/pulls/${number}`, { token });
		return { mergeable: toMergeable(p), baseSha: p.base?.sha || null };
	};
	const first = await ask();
	if (first.mergeable !== "unknown" || retryMs <= 0) return first;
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

export type PullState = PullDto & { mergeable: Mergeable | null; headSha: string; baseSha: string | null };

/**
 * Everything the merge queue needs to know about a pull request, from one `/pulls/{n}` call: open, merged or closed,
 * whether it can be merged (null once it is not open), and the commit its CI checks run on.
 */
export async function pullState(env: Env, token: string, fullName: string, number: number): Promise<PullState> {
	const p = await githubRest<GithubPull & { mergeable?: boolean | null; mergeable_state?: string; head: { sha: string }; base?: { sha?: string } }>(env, `/repos/${fullName}/pulls/${number}`, { token });
	const pr = toPr(p);
	return { ...pr, mergeable: pr.state === "open" ? toMergeable(p) : null, headSha: p.head.sha, baseSha: p.base?.sha || null };
}

export type ChecksState = "pending" | "passed" | "failed";

/** What a check run or commit status that finished badly concludes; anything else that finished counts as passed. */
const FAILED_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"]);

/**
 * The CI result of a commit: its check runs (GitHub Actions and other apps) and its commit statuses (older CI
 * services), together. `pending` while any still runs, `failed` (with the names of the failing ones) as soon as one
 * failed, `passed` when all finished well. A commit with no checks at all has passed: there is nothing to wait for.
 */
export async function pullChecks(env: Env, token: string, fullName: string, headSha: string): Promise<{ state: ChecksState; failing: string[] }> {
	let runs: { name: string; status: string; conclusion: string | null }[];
	let statuses: { context: string; state: string }[] = [];
	try {
		runs = (await githubRest<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>(env, `/repos/${fullName}/commits/${headSha}/check-runs`, { token, query: { per_page: 100 } })).check_runs;
		// A check run still running keeps it pending whatever the statuses say: they are read once the runs are done
		// (or one failed, to name every failing check), which saves a call on every look while CI runs.
		const running = runs.some((r) => r.status !== "completed");
		const failed = runs.some((r) => r.status === "completed" && FAILED_CONCLUSIONS.has(r.conclusion ?? ""));
		if (!running || failed) statuses = (await githubRest<{ statuses: { context: string; state: string }[] }>(env, `/repos/${fullName}/commits/${headSha}/status`, { token, query: { per_page: 100 } })).statuses;
	} catch (err) {
		if (err instanceof GithubError && (err.githubStatus === 403 || err.githubStatus === 404))
			throw new RequestError(409, "github_checks_forbidden", `Yard cannot read the CI checks of ${fullName}: its GitHub App needs the “Checks: read” and “Commit statuses: read” permissions. Accept the new permissions on GitHub, or turn “wait for CI checks” off.`);
		throw err;
	}
	const failing = [...runs.filter((r) => r.status === "completed" && FAILED_CONCLUSIONS.has(r.conclusion ?? "")).map((r) => r.name), ...statuses.filter((s) => s.state === "failure" || s.state === "error").map((s) => s.context)];
	if (failing.length) return { state: "failed", failing: [...new Set(failing)] };
	const pending = runs.some((r) => r.status !== "completed") || statuses.some((s) => s.state === "pending");
	return { state: pending ? "pending" : "passed", failing: [] };
}

/**
 * Makes `branch` on GitHub from `from` unless it is there. Two making it at once is fine: the loser's 422 means it is there.
 * Answers whether it was made.
 */
export async function ensureBranch(env: Env, token: string, fullName: string, branch: string, from: string): Promise<boolean> {
	const ref = (name: string) => `/repos/${fullName}/git/ref/heads/${name.split("/").map(encodeURIComponent).join("/")}`;
	const there = await githubRest<{ object: { sha: string } }>(env, ref(branch), { token }).then(
		() => true,
		(err) => {
			if (err instanceof GithubError && err.githubStatus === 404) return false;
			throw err;
		},
	);
	if (there) return false;
	const base = await githubRest<{ object: { sha: string } }>(env, ref(from), { token });
	try {
		await githubRest(env, `/repos/${fullName}/git/refs`, { token, method: "POST", body: { ref: `refs/heads/${branch}`, sha: base.object.sha } });
		return true;
	} catch (err) {
		if (err instanceof GithubError && err.githubStatus === 422) return false;
		throw err;
	}
}
