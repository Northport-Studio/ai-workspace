/**
 * A small stand-in for GitHub (API and web host on one origin) for tests.
 * Repositories are real bare git repos on disk, so clone, push and merge
 * behave like the real thing. Tokens are plain strings that name the user:
 * `ghu_<login>` (OAuth), `ghp_<login>` (personal access token),
 * `ghs_installation_<id>` (installation: long enough to pass for a real token where one is checked). App JWTs are accepted unverified.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { git as run, gitRepo } from "./git.ts";
import { tempDir } from "./temp.ts";

interface FakeUser {
	id: number;
	login: string;
	name: string;
	email: string;
	/** Repos (`owner/name`) this person can see. */
	repos: Set<string>;
}

interface FakeRepo {
	fullName: string;
	private: boolean;
	description: string | null;
	defaultBranch: string;
	dir: string;
	/** The repository this one is a fork of. */
	parent?: string;
}

interface FakePull {
	number: number;
	repo: string;
	title: string;
	body: string;
	head: string;
	base: string;
	state: "open" | "closed";
	mergedAt: string | null;
	author: string;
	draft?: boolean;
	/** The repository the head branch is in when it is not this one (a pull request from a fork). */
	headRepo?: string;
	/** Opened from a fork's branch: its commits are fetched into `refs/pull/<n>/head` here, as GitHub does. */
	fromFork?: boolean;
	/** The commit its merge left on the base branch. */
	mergeSha?: string;
}

export interface FakeGithub {
	url: string;
	/** Adds a person. `repos` are the repositories they can access. */
	addUser(login: string, options?: { name?: string; email?: string; repos?: string[] }): FakeUser;
	/** With `parent`, a fork of that repository (added first): a copy of its history, and GitHub's `fork`/`parent`. */
	addRepo(fullName: string, options?: { private?: boolean; description?: string; files?: Record<string, string>; parent?: string }): Promise<FakeRepo>;
	addInstallation(id: number, account: string, type?: "Organization" | "User"): void;
	/** The person the browser-facing pages (authorize, install) act as. */
	actingAs(login: string): void;
	/** Where the App's install flow sends the browser back to. */
	installCallback: string;
	nextInstallationId: number;
	pulls: FakePull[];
	/** Numbers of the pull requests that were merged through the API, in order. */
	merges: number[];
	/** Numbers of the draft pull requests marked ready for review (GraphQL `markPullRequestReadyForReview`), in order. */
	readied: number[];
	/** Refresh grants served so far. */
	refreshes: number;
	/** CI results by commit sha (`/commits/{sha}/check-runs` and `/status`), `*` for every other commit. A commit with none has no checks. */
	checks: Map<string, { runs: { name: string; status: "queued" | "in_progress" | "completed"; conclusion: string | null }[]; statuses: { context: string; state: "pending" | "success" | "failure" | "error" }[] }>;
	/** Answer 403 to the checks endpoints, as GitHub does when the App lacks the permission. */
	checksForbidden: boolean;
	/** How many times the checks endpoints were read. */
	checkReads: number;
	/** Pull request numbers GitHub calls conflicting, whatever git says, until their branch moves (a push). */
	conflictUntilPush: Map<number, string | null>;
	/** Pull request numbers whose merge is refused, as branch protection does while a review is required. */
	refuseMerge: Set<number>;
	/** Every installation token minted, in order, with the body it was asked for (`repositories`, `permissions`). */
	tokenRequests: { installationId: number; body: Record<string, unknown> | null }[];
	/** Every REST request, in order: the token it came with (empty without one), and whether it was answered "rate limited". */
	requests: FakeRequest[];
	/** How many REST requests came with this token. */
	requestCount(token: string): number;
	/**
	 * Answers the next `count` REST requests with GitHub's primary rate limit: 403, `x-ratelimit-remaining: 0`, resetting
	 * in `resetInSeconds`; with `secondary`, its secondary limit instead: 403, "secondary rate limit", `retry-after`.
	 */
	rateLimit(count: number, resetInSeconds?: number, kind?: "primary" | "secondary"): void;
	/** When set, every REST answer reports this much of the hourly budget left (`x-ratelimit-remaining` / `-reset`, epoch seconds). */
	budget: { remaining: number; reset: number } | null;
	/** As GitHub does, a GET's answer carries an `etag`, and the same GET with that `if-none-match` gets an empty 304. */
	etags: boolean;
	/** Answers the next `count` REST requests with `answer` instead: an error GitHub can give that the fake has no state for. */
	answerNext(count: number, answer: (req: Request) => Response): void;
	git(repo: string, ...args: string[]): Promise<string>;
	stop(): void;
}

export interface FakeRequest {
	token: string;
	method: string;
	path: string;
	at: number;
	limited: boolean;
	/** The `if-none-match` it came with: a conditional GET. */
	ifNoneMatch: string | null;
}


export function startFakeGithub(): FakeGithub {
	const root = tempDir("yard-github-");
	const users = new Map<string, FakeUser>();
	const repos = new Map<string, FakeRepo>();
	const installations = new Map<number, { account: string; type: string }>();
	const pulls: FakePull[] = [];
	let acting = "";
	let userSeq = 1000;
	let pullSeq = 820;

	const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
	const notFound = () => json({ message: "Not Found" }, 404);
	/** GitHub's 422: "Validation Failed", the reason in `errors`. */
	const validationFailed = (...errors: Record<string, string>[]) => json({ message: "Validation Failed", errors, documentation_url: "https://docs.github.com/rest" }, 422);
	const repoJson = (r: FakeRepo) => ({ full_name: r.fullName, description: r.description, private: r.private, default_branch: r.defaultBranch, clone_url: `file://${r.dir}`, permissions: { push: true }, fork: !!r.parent, ...(r.parent ? { parent: { full_name: r.parent } } : {}) });
	/** Where a pull request's head commit is in its base repository. */
	const headRef = (p: FakePull) => (p.fromFork ? `refs/pull/${p.number}/head` : `refs/heads/${p.head}`);
	/** A fork's pull request follows pushes to the fork's branch, as GitHub's does. */
	const syncHead = async (dir: string, p: FakePull) => {
		const from = p.fromFork && p.headRepo ? repos.get(p.headRepo) : undefined;
		if (from) await run(dir, "fetch", "-q", from.dir, `+refs/heads/${p.head}:refs/pull/${p.number}/head`).catch(() => "");
	};
	/** Whether the pull request's head merges into its base without a conflict. */
	const canMerge = async (dir: string, p: FakePull): Promise<boolean> => {
		await syncHead(dir, p);
		const proc = Bun.spawn(["git", "merge-tree", "--write-tree", `refs/heads/${p.base}`, headRef(p)], { cwd: dir, stdout: "ignore", stderr: "ignore" });
		return (await proc.exited) === 0;
	};
	const pullJson = (p: FakePull) => ({
		number: p.number,
		html_url: `${fake.url}/${p.repo}/pull/${p.number}`,
		title: p.title,
		state: p.state,
		body: p.body,
		draft: !!p.draft,
		node_id: `PR_${p.number}`,
		merged_at: p.mergedAt,
		merge_commit_sha: p.mergeSha ?? null,
		user: { login: p.author },
		head: { ref: p.head, sha: "", repo: { full_name: p.headRepo ?? p.repo } },
		base: { ref: p.base },
		updated_at: new Date().toISOString(),
	});

	function userFor(req: Request): FakeUser | null {
		const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
		const m = token.match(/^gh[up]_([A-Za-z0-9-]+?)(?:_r\d+)?$/);
		return m ? (users.get(m[1]!) ?? null) : null;
	}
	const canSee = (user: FakeUser | null, repo: FakeRepo) => !repo.private || !!user?.repos.has(repo.fullName);

	async function createRepo(fullName: string, options: { private?: boolean; description?: string; files?: Record<string, string>; parent?: string } = {}): Promise<FakeRepo> {
		const dir = join(root, `${fullName}.git`);
		const parent = options.parent ? repos.get(options.parent) : undefined;
		if (parent) {
			mkdirSync(join(dir, ".."), { recursive: true });
			await run(join(dir, ".."), "clone", "-q", "--bare", parent.dir, dir);
			await run(dir, "config", "receive.denyNonFastForwards", "false");
			const fork: FakeRepo = { fullName, private: options.private ?? parent.private, description: options.description ?? parent.description, defaultBranch: parent.defaultBranch, dir, parent: parent.fullName };
			repos.set(fullName, fork);
			return fork;
		}
		await gitRepo({ dir, bare: true, files: options.files ?? { "README.md": `# ${fullName.split("/")[1]}\n` } });
		const repo: FakeRepo = { fullName, private: options.private ?? true, description: options.description ?? null, defaultBranch: "main", dir };
		repos.set(fullName, repo);
		return repo;
	}

	let limitNext = { count: 0, reset: 0, seconds: 0, kind: "primary" as "primary" | "secondary" };
	let answerNext = { count: 0, answer: (_req: Request) => new Response() };

	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			const path = new URL(req.url).pathname;
			// Browser pages and the OAuth token endpoint are not the REST API: not counted, never rate limited.
			if (path.startsWith("/login/") || path.startsWith("/apps/")) return handle(req);
			const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
			const ifNoneMatch = req.headers.get("if-none-match");
			const request: FakeRequest = { token, method: req.method, path, at: Date.now(), limited: false, ifNoneMatch };
			fake.requests.push(request);
			if (answerNext.count > 0) {
				answerNext.count--;
				return answerNext.answer(req);
			}
			if (limitNext.count > 0) {
				limitNext.count--;
				request.limited = true;
				const id = userFor(req)?.id ?? 0;
				if (limitNext.kind === "secondary") {
					return new Response(JSON.stringify({ message: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.", documentation_url: "https://docs.github.com/rest/overview/rate-limits-for-the-rest-api#about-secondary-rate-limits" }), {
						status: 403,
						headers: { "content-type": "application/json", "retry-after": String(limitNext.seconds) },
					});
				}
				return new Response(JSON.stringify({ message: `API rate limit exceeded for user ID ${id}.`, documentation_url: "https://docs.github.com/rest/overview/rate-limits-for-the-rest-api" }), {
					status: 403,
					headers: { "content-type": "application/json", "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "0", "x-ratelimit-used": "5000", "x-ratelimit-reset": String(limitNext.reset), "x-ratelimit-resource": "core" },
				});
			}
			const res = await handle(req);
			if (fake.etags && req.method === "GET" && res.status === 200) {
				const etag = `"${Bun.hash(await res.clone().arrayBuffer()).toString(16)}"`;
				if (ifNoneMatch === etag) return new Response(null, { status: 304, headers: { etag } });
				res.headers.set("etag", etag);
			}
			if (fake.budget) {
				res.headers.set("x-ratelimit-limit", "5000");
				res.headers.set("x-ratelimit-remaining", String(fake.budget.remaining));
				res.headers.set("x-ratelimit-reset", String(fake.budget.reset));
				res.headers.set("x-ratelimit-resource", "core");
			}
			return res;
		},
	});

	async function handle(req: Request): Promise<Response> {
		const url = new URL(req.url);
		const path = url.pathname;
		const body = req.method === "GET" ? null : ((await req.json().catch(() => null)) as Record<string, unknown> | null);

		// --- browser-facing pages -------------------------------------------------
		if (path === "/login/oauth/authorize") {
			const back = new URL(url.searchParams.get("redirect_uri")!);
			back.searchParams.set("code", `code_${acting}`);
			back.searchParams.set("state", url.searchParams.get("state") ?? "");
			return Response.redirect(back.toString(), 302);
		}
		if (/^\/apps\/[^/]+\/installations\/new$/.test(path)) {
			const back = new URL(fake.installCallback);
			back.searchParams.set("installation_id", String(fake.nextInstallationId));
			back.searchParams.set("setup_action", "install");
			// With "Request user authorization during installation" GitHub also returns an OAuth code.
			back.searchParams.set("code", `code_${acting}`);
			back.searchParams.set("state", url.searchParams.get("state") ?? "");
			return Response.redirect(back.toString(), 302);
		}

		// --- OAuth token endpoint -------------------------------------------------
		if (path === "/login/oauth/access_token") {
			if (body?.grant_type === "refresh_token") {
				const m = String(body.refresh_token ?? "").match(/^ghr_([A-Za-z0-9-]+)/);
				if (!m || !users.has(m[1]!)) return json({ error: "bad_refresh_token" });
				fake.refreshes++;
				return json({ access_token: `ghu_${m[1]}_r${fake.refreshes}`, expires_in: 28800, refresh_token: `ghr_${m[1]}`, refresh_token_expires_in: 15897600 });
			}
			const login = String(body?.code ?? "").replace(/^code_/, "");
			if (!users.has(login)) return json({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." });
			return json({ access_token: `ghu_${login}`, expires_in: 28800, refresh_token: `ghr_${login}`, refresh_token_expires_in: 15897600 });
		}

		// --- REST -----------------------------------------------------------------
		const user = userFor(req);
		// GraphQL: taking a pull request out of draft, and a repository's open pull requests with their checks.
		if (path === "/graphql" && req.method === "POST") {
			const viaInstallation = (req.headers.get("authorization") ?? "").includes("ghs_");
			if (!user && !viaInstallation) return json({ message: "Bad credentials" }, 401);
			const query = String(body?.query ?? "");
			if (query.includes("pullRequests(")) {
				const vars = (body?.variables ?? {}) as { owner?: string; name?: string; first?: number };
				const repo = repos.get(`${vars.owner}/${vars.name}`);
				if (!repo || (!viaInstallation && !canSee(user, repo))) return json({ data: { repository: null }, errors: [{ type: "NOT_FOUND", message: `Could not resolve to a Repository with the name '${vars.owner}/${vars.name}'.` }] });
				const open = pulls.filter((p) => p.repo === repo.fullName && p.state === "open").sort((a, b) => b.number - a.number).slice(0, vars.first ?? 30);
				const nodes = await Promise.all(
					open.map(async (p) => {
						const sha = await run(repo.dir, "rev-parse", headRef(p)).catch(() => "");
						const found = fake.checks.get(sha) ?? fake.checks.get("*") ?? { runs: [], statuses: [] };
						fake.checkReads++;
						const states = [
							...found.runs.map((r) => (r.status !== "completed" ? "PENDING" : r.conclusion === "success" || r.conclusion === "neutral" || r.conclusion === "skipped" ? "SUCCESS" : "FAILURE")),
							...found.statuses.map((s) => (s.state === "success" ? "SUCCESS" : s.state === "pending" ? "PENDING" : "FAILURE")),
						];
						const rollup = states.length ? (states.includes("FAILURE") ? "FAILURE" : states.includes("PENDING") ? "PENDING" : "SUCCESS") : null;
						const mergeable = fake.conflictUntilPush.has(p.number) ? "CONFLICTING" : (await canMerge(repo.dir, p)) ? "MERGEABLE" : "CONFLICTING";
						return {
							number: p.number,
							title: p.title,
							url: `${fake.url}/${p.repo}/pull/${p.number}`,
							headRefName: p.head,
							baseRefName: p.base,
							isDraft: !!p.draft,
							isCrossRepository: !!p.headRepo && p.headRepo !== p.repo,
							mergeable,
							updatedAt: new Date().toISOString(),
							author: { login: p.author },
							commits: { nodes: [{ commit: { statusCheckRollup: rollup ? { state: rollup } : null } }] },
						};
					}),
				);
				return json({ data: { repository: { pullRequests: { nodes } } } });
			}
			if (!user) return json({ message: "Bad credentials" }, 401);
			if (!query.includes("markPullRequestReadyForReview")) return json({ errors: [{ message: "This fake GitHub only knows markPullRequestReadyForReview." }] });
			const id = String((body?.variables as { id?: unknown } | undefined)?.id ?? "");
			const pull = pulls.find((p) => `PR_${p.number}` === id);
			const repo = pull ? repos.get(pull.repo) : undefined;
			if (!pull || !repo || !canSee(user, repo)) return json({ data: null, errors: [{ type: "NOT_FOUND", message: `Could not resolve to a node with the global id of '${id}'` }] });
			pull.draft = false;
			fake.readied.push(pull.number);
			return json({ data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
		}
		if (path === "/user") return user ? json({ id: user.id, login: user.login, name: user.name, email: null }) : json({ message: "Bad credentials" }, 401);
		if (path === "/user/emails") return user ? json([{ email: user.email, primary: true, verified: true }]) : json({ message: "Bad credentials" }, 401);
		if (path === "/user/repos" && req.method === "GET") return user ? json([...repos.values()].filter((r) => user.repos.has(r.fullName)).map(repoJson)) : json({ message: "Bad credentials" }, 401);
		// Repo search (Mods › Add from GitHub asks `topic:yard-mod …`): the fake's repos carry no topics, so it finds none.
		if (path === "/search/repositories" && req.method === "GET") return json({ total_count: 0, incomplete_results: false, items: [] });

		let m = path.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/);
		if (m) {
			const inst = installations.get(Number(m[1]));
			if (!inst) return notFound();
			if (m[2]) {
				fake.tokenRequests.push({ installationId: Number(m[1]), body });
				return json({ token: `ghs_installation_${m[1]}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }, 201);
			}
			return json({ id: Number(m[1]), account: { login: inst.account, type: inst.type }, suspended_at: null });
		}

		// Installations a user can see: their own account's, and those of accounts they have a repository under.
		if (path === "/user/installations" && req.method === "GET") {
			if (!user) return json({ message: "Bad credentials" }, 401);
			const visible = [...installations].filter(([, i]) => i.account === user.login || [...user.repos].some((r) => r.startsWith(`${i.account}/`)));
			return json({ total_count: visible.length, installations: visible.map(([id, i]) => ({ id, account: { login: i.account, type: i.type } })) });
		}

		m = path.match(/^\/user\/installations\/(\d+)\/repositories$/);
		if (m) {
			const inst = installations.get(Number(m[1]));
			if (!user || !inst) return notFound();
			const list = [...repos.values()].filter((r) => r.fullName.startsWith(`${inst.account}/`) && canSee(user, r));
			return json({ total_count: list.length, repositories: list.map(repoJson) });
		}

		if ((path === "/user/repos" || /^\/orgs\/[^/]+\/repos$/.test(path)) && req.method === "POST") {
			if (!user) return json({ message: "Bad credentials" }, 401);
			const owner = path === "/user/repos" ? user.login : path.split("/")[2]!;
			const fullName = `${owner}/${String(body?.name)}`;
			if (repos.has(fullName)) return json({ message: "Repository creation failed.", errors: [{ resource: "Repository", code: "custom", field: "name", message: "name already exists on this account" }] }, 422);
			const created = await createRepo(fullName, { private: body?.private !== false });
			user.repos.add(fullName);
			return json(repoJson(created), 201);
		}

		// One branch or tag (`GET /git/ref/heads/<branch>`), as the merge queue reads before making a branch.
		m = path.match(/^\/repos\/([^/]+\/[^/]+)\/git\/ref\/((?:heads|tags)\/.+)$/);
		if (m && req.method === "GET") {
			const repo = repos.get(m[1]!);
			if (!repo || !user || !canSee(user, repo)) return notFound();
			const ref = `refs/${m[2]!.split("/").map(decodeURIComponent).join("/")}`;
			const sha = await run(repo.dir, "rev-parse", "--verify", "-q", `${ref}^{commit}`).then((out) => out.trim(), () => "");
			if (!sha) return notFound();
			return json({ ref, object: { sha, type: "commit" } });
		}

		// A tag made through the API (`POST /git/refs`, `PATCH /git/refs/tags/<tag>`), as a goal's stage checkpoint is;
		// a branch can be made too (`POST /git/refs` with `refs/heads/<branch>`).
		m = path.match(/^\/repos\/([^/]+\/[^/]+)\/git\/refs(?:\/(tags\/[^/]+))?$/);
		if (m && (req.method === "POST" || req.method === "PATCH")) {
			const repo = repos.get(m[1]!);
			if (!repo || !user || !canSee(user, repo)) return notFound();
			const ref = req.method === "POST" ? String(body?.ref ?? "") : `refs/${m[2]}`;
			const sha = String(body?.sha ?? "");
			const named = /^refs\/tags\/[A-Za-z0-9._-]+$/.test(ref) || (req.method === "POST" && /^refs\/heads\/[A-Za-z0-9._/-]+$/.test(ref));
			if (!named || !/^[0-9a-f]{7,40}$/.test(sha)) return validationFailed({ resource: "Reference", field: /^[0-9a-f]{7,40}$/.test(sha) ? "ref" : "sha", code: "invalid" });
			const exists = await run(repo.dir, "rev-parse", "--verify", ref).then(() => true, () => false);
			if (req.method === "POST" && exists) return json({ message: "Reference already exists" }, 422);
			await run(repo.dir, "update-ref", ref, sha);
			return json({ ref, object: { sha, type: "commit" } }, req.method === "POST" ? 201 : 200);
		}

		// One pull request: like GitHub, only this (not the list) says whether it can be merged.
		m = path.match(/^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/);
		if (m && req.method === "GET") {
			const repo = repos.get(m[1]!);
			const pull = repo ? pulls.find((p) => p.repo === repo.fullName && p.number === Number(m![2])) : undefined;
			if (!repo || !pull) return notFound();
			await syncHead(repo.dir, pull);
			const sha = await run(repo.dir, "rev-parse", headRef(pull)).catch(() => "");
			if (fake.conflictUntilPush.has(pull.number) && (fake.conflictUntilPush.get(pull.number) ?? sha) !== sha) fake.conflictUntilPush.delete(pull.number);
			else if (fake.conflictUntilPush.has(pull.number)) fake.conflictUntilPush.set(pull.number, sha);
			const forced = pull.state === "open" && fake.conflictUntilPush.has(pull.number);
			const mergeable = pull.state === "open" ? !forced && (await canMerge(repo.dir, pull)) : null;
			const baseSha = await run(repo.dir, "rev-parse", `refs/heads/${pull.base}`).catch(() => "");
			return json({ ...pullJson(pull), head: { ...pullJson(pull).head, sha }, base: { ref: pull.base, sha: baseSha }, mergeable, mergeable_state: mergeable === null ? "unknown" : mergeable ? "clean" : "dirty" });
		}

		m = path.match(/^\/repos\/([^/]+\/[^/]+)\/commits\/([0-9a-f]+)\/(check-runs|status)$/);
		if (m && req.method === "GET") {
			const repo = repos.get(m[1]!);
			if (!repo || !canSee(user, repo)) return notFound();
			fake.checkReads++;
			if (fake.checksForbidden) return json({ message: "Resource not accessible by integration" }, 403);
			const found = fake.checks.get(m[2]!) ?? fake.checks.get("*") ?? { runs: [], statuses: [] };
			if (m[3] === "check-runs") return json({ total_count: found.runs.length, check_runs: found.runs });
			const states = found.statuses.map((x) => x.state);
			const state = states.some((x) => x === "failure" || x === "error") ? "failure" : states.every((x) => x === "success") && states.length ? "success" : "pending";
			return json({ state, total_count: found.statuses.length, statuses: found.statuses });
		}

		m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/pulls(?:\/(\d+)(\/merge)?)?)?$/);
		if (m) {
			const repo = repos.get(m[1]!);
			const viaInstallation = (req.headers.get("authorization") ?? "").includes("ghs_");
			if (!repo || (!viaInstallation && !canSee(user, repo))) return notFound();
			if (!m[2]) return json(repoJson(repo));
			if (m[3] && !m[4]) {
				const pull = pulls.find((p) => p.repo === repo.fullName && p.number === Number(m![3]));
				if (!pull) return notFound();
				if (req.method === "PATCH") {
					if (!user) return json({ message: "Bad credentials" }, 401);
					if (typeof body?.body === "string") pull.body = body.body;
					if (typeof body?.base === "string" && body.base !== pull.base) {
						// As GitHub does: the new base must exist, and the head must still have commits it lacks.
						const base = body.base;
						if (!(await run(repo.dir, "rev-parse", "--verify", "-q", `refs/heads/${base}`).catch(() => ""))) return validationFailed({ resource: "PullRequest", field: "base", code: "invalid" });
						await syncHead(repo.dir, pull);
						const contained = await run(repo.dir, "merge-base", "--is-ancestor", headRef(pull), `refs/heads/${base}`).then(() => true, () => false);
						if (contained) return validationFailed({ resource: "PullRequest", code: "custom", message: `There are no new commits between base branch '${base}' and head branch '${pull.head}'.` });
					}
					if (typeof body?.title === "string") pull.title = body.title;
					if (typeof body?.base === "string") pull.base = body.base;
				}
				return json(pullJson(pull));
			}
			if (m[3]) {
				const pull = pulls.find((p) => p.repo === repo.fullName && p.number === Number(m![3]));
				if (!pull || pull.state !== "open") return json({ message: "Pull Request is not mergeable" }, 405);
				if (!(await canMerge(repo.dir, pull))) return json({ message: "Pull Request has merge conflicts" }, 405);
				if (fake.refuseMerge.has(pull.number)) return json({ message: "At least 1 approving review is required by reviewers with write access." }, 405);
				fake.merges.push(pull.number);
				const head = await run(repo.dir, "rev-parse", headRef(pull));
				await run(repo.dir, "update-ref", `refs/heads/${pull.base}`, head);
				pull.mergeSha = head;
				pull.state = "closed";
				pull.mergedAt = new Date().toISOString();
				return json({ merged: true });
			}
			if (req.method === "GET") {
				const [owner, head] = url.searchParams.get("head")?.split(":") ?? [];
				const state = url.searchParams.get("state") ?? "open";
				// A fork's pull requests are told apart by the fork's owner, as GitHub does; others match by branch alone.
				const byOwner = (p: FakePull) => !p.fromFork || p.headRepo!.split("/")[0] === owner;
				return json(pulls.filter((p) => p.repo === repo.fullName && (!head || (p.head === head && byOwner(p))) && (state === "all" || p.state === state)).sort((a, b) => b.number - a.number).map(pullJson));
			}
			if (!user) return json({ message: "Bad credentials" }, 401);
			// `<owner>:<branch>` names a branch of that owner's fork of this repository.
			const [prefix, branch] = String(body?.head).includes(":") ? String(body?.head).split(":") : [repo.fullName.split("/")[0], String(body?.head)];
			const from = prefix === repo.fullName.split("/")[0] ? repo : [...repos.values()].find((r) => r.parent === repo.fullName && r.fullName.split("/")[0] === prefix);
			const head = branch!;
			const exists = from ? await run(from.dir, "rev-parse", "--verify", "-q", `refs/heads/${head}`).catch(() => "") : "";
			const base = String(body?.base);
			const baseExists = await run(repo.dir, "rev-parse", "--verify", "-q", `refs/heads/${base}`).catch(() => "");
			const fromFork = !!from && from !== repo;
			if (!exists) return validationFailed({ resource: "PullRequest", field: "head", code: "invalid" });
			if (fromFork && !baseExists) return validationFailed({ resource: "PullRequest", field: "base", code: "invalid" });
			if (pulls.some((p) => p.repo === repo.fullName && p.head === head && (p.headRepo ?? p.repo) === from!.fullName && p.state === "open")) return validationFailed({ resource: "PullRequest", code: "custom", message: `A pull request already exists for ${prefix}:${head}.` });
			const pull: FakePull = { number: ++pullSeq, repo: repo.fullName, title: String(body?.title), body: String(body?.body ?? ""), head, base, state: "open", mergedAt: null, author: user.login, draft: body?.draft === true, ...(fromFork ? { headRepo: from!.fullName, fromFork: true } : {}) };
			pulls.push(pull);
			await syncHead(repo.dir, pull);
			return json(pullJson(pull), 201);
		}

		return notFound();
	}

	const fake: FakeGithub = {
		url: `http://localhost:${server.port}`,
		installCallback: "",
		nextInstallationId: 1,
		pulls,
		merges: [],
		readied: [],
		refreshes: 0,
		checks: new Map(),
		checksForbidden: false,
		checkReads: 0,
		conflictUntilPush: new Map(),
		refuseMerge: new Set(),
		tokenRequests: [],
		requests: [],
		requestCount: (token) => fake.requests.filter((r) => r.token === token).length,
		rateLimit(count, resetInSeconds = 60, kind = "primary") {
			limitNext = { count, reset: Math.ceil(Date.now() / 1000) + resetInSeconds, seconds: resetInSeconds, kind };
		},
		budget: null,
		etags: false,
		answerNext(count, answer) {
			answerNext = { count, answer };
		},
		addUser(login, options = {}) {
			const user: FakeUser = { id: ++userSeq, login, name: options.name ?? login, email: options.email ?? `${login}@example.com`, repos: new Set(options.repos ?? []) };
			users.set(login, user);
			if (!acting) acting = login;
			return user;
		},
		addRepo: createRepo,
		addInstallation(id, account, type = "Organization") {
			installations.set(id, { account, type });
		},
		actingAs(login) {
			acting = login;
		},
		git(repo, ...args) {
			const r = repos.get(repo);
			if (!r || !existsSync(r.dir)) throw new Error(`unknown repo ${repo}`);
			return run(r.dir, ...args);
		},
		stop: () => server.stop(true),
	};
	return fake;
}
