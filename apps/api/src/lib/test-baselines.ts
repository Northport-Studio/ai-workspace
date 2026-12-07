import { compareVersions, criterionKey, RequestError, tickCriterion } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import type { TestBaseline, TestCommandResult, TestComparison, TestConfig, TestConfigBody, TestFailure, TestRun, TestRunBase } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { TestsRunResult } from "@yard/shared/protocol";
import { compareFailures, describeFailure, type RunFormat } from "@yard/shared/tests";
import { and, desc, eq, isNull, ne, or } from "drizzle-orm";
import { container, containerRepo, criterionBlock, repo, testBaseline, testConfig, testRun, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify } from "./notify.ts";

type BaselineRow = typeof testBaseline.$inferSelect;
type ConfigRow = typeof testConfig.$inferSelect;
type RunRow = typeof testRun.$inferSelect;
type RepoRow = typeof repo.$inferSelect;
type ContainerRow = typeof container.$inferSelect;
type BlockRow = typeof criterionBlock.$inferSelect;
export interface TestWorkspace {
	id: string;
	orgId: string;
	runnerId: string | null;
}

/** The first runner version that has `tests.run`. */
export const TESTS_RUNNER_VERSION = "0.18.0";
/** The first runner version that runs an agent's own command on the base (`format: "progress"`, `dir`). */
export const BASE_CHECK_RUNNER_VERSION = "0.38.0";
/** At most this many failures of a blocked criterion are kept on it. */
export const BLOCK_FAILURES = 10;
/** How long a setup may take on the runner (`apps/runner/src/tests/run.ts`), on top of the commands' own timeouts. */
const SETUP_MS = 20 * 60_000;
/** Checking out, merging and cleaning up around a run. */
const SLACK_MS = 5 * 60_000;
/** How often a baseline another process (or an earlier start of this one) is taking is looked at again. */
const POLL_MS = 2_000;

const short = (sha: string) => sha.slice(0, 7);
const noConfig = (slug: string) =>
	new RequestError(409, "no_test_config", `Yard has no test config for ${slug}, so it has no baseline. Set one up: yard tests config set ${slug} <file.json> (the commands, their output format and an optional setup).`);
const outdated = () => new RequestError(409, "runner_outdated", `This workspace's computer is too old to run tests: update the computer (${TESTS_RUNNER_VERSION} or newer) to use test baselines.`);

/** What `tests.run` is asked to run: a test config's commands, or an agent's own command (`checkOnBase`). */
interface RunSpec {
	setup: string | null;
	commands: { name: string; run: string; format: RunFormat; timeoutMin?: number; dir?: string }[];
}

/** How long a whole run of a config may take. */
const runBudgetMs = (config: RunSpec) => (config.setup ? SETUP_MS : 0) + config.commands.reduce((sum, c) => sum + (c.timeoutMin ?? 30) * 60_000, 0) + SLACK_MS;

/** A run's outcome per command, and its failures labelled with the command they came from. */
function readRun(result: TestsRunResult): { perCommand: TestCommandResult[]; failures: TestFailure[] } {
	const perCommand: TestCommandResult[] = [];
	const failures: TestFailure[] = [];
	if (result.setupFailed) perCommand.push({ name: "setup", exit: result.setupFailed.exit, ok: false, count: 0, oomKilled: result.setupFailed.oomKilled, why: result.setupFailed.why });
	for (const c of result.commands) {
		perCommand.push({ name: c.name, exit: c.exit, ok: c.ok, count: c.failures.length, oomKilled: c.oomKilled, why: c.why });
		for (const f of c.failures) failures.push({ ...f, command: c.name });
	}
	return { perCommand, failures };
}

/** Why a run has no complete result: the commands that could not be read, with their reasons. Null when every one could. */
export function unreadable(perCommand: TestCommandResult[]): string | null {
	const bad = perCommand.filter((c) => !c.ok);
	return bad.length ? bad.map((c) => `${c.name}: ${c.why ?? "no result"}`).join("; ") : null;
}

/**
 * Test baselines (`docs/public/test-baselines.md`): for each repository and base commit, what fails there, so a
 * project's failures can be sorted into its own and those already on the base. A baseline is taken at most once per
 * sha; runs on one runner go one at a time. Blocked criteria (`criterion_block`) are re-checked when a baseline for a
 * new sha is ready.
 */
export class TestBaselines {
	/** Baselines being taken by this process, by `<workspace>:<repo>:<sha>`: a second caller waits for the first. */
	readonly #taking = new Map<string, Promise<BaselineRow>>();
	/** The last run queued on each runner: the next one starts after it. */
	readonly #queues = new Map<string, Promise<unknown>>();
	/** Long work the `yard` command polls for (`job`), by id. */
	readonly #jobs = new Map<string, { done: boolean; value?: unknown; error?: unknown; at: number; progress?: () => string[] }>();
	/** Re-checks running now, by `<block id>:<sha>`. */
	readonly #rechecks = new Map<string, Promise<void>>();
	/** Runs whose check on the base branch this process runs now. */
	readonly #onBase = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		// A baseline's commands moved on: everyone looking at the repository sees how far they are, without reading it again.
		this.deps.testRuns.changed.push((workspaceId, containerId, _runs, run) => {
			if (containerId === null && run.origin === "baseline" && run.repo) this.deps.broker.publish(`ws:${workspaceId}`, "tests.baseline", { workspaceId, repo: run.repo, progress: this.deps.testRuns.forBaseline(workspaceId, run.repo) });
		});
		// The workspace's copy of a repository moved: a baseline for the new head, where tests are set up.
		this.deps.repos.headChanged.push((ws, repoRow, head) => {
			void this.config(ws.id, repoRow.id)
				.then((config) => (config ? this.ensure(ws, repoRow, head) : null))
				.catch((err) => console.error(JSON.stringify({ tag: "test_baseline_failed", workspaceId: ws.id, repo: repoRow.slug, error: String(err instanceof Error ? err.message : err) })));
		});
	}

	// ---- config ------------------------------------------------------------------------

	async config(workspaceId: string, repoId: string): Promise<ConfigRow | null> {
		const [row] = await this.deps.db.select().from(testConfig).where(and(eq(testConfig.workspaceId, workspaceId), eq(testConfig.repoId, repoId)));
		return row ?? null;
	}

	configDto(row: ConfigRow, slug: string): TestConfig {
		return { repo: slug, setup: row.setup, commands: row.commands, updatedAt: row.updatedAt.toISOString() };
	}

	async setConfig(workspaceId: string, repoId: string, body: TestConfigBody, userId: string): Promise<ConfigRow> {
		const names = new Set(body.commands.map((c) => c.name));
		if (names.size !== body.commands.length || names.has("setup")) throw new RequestError(400, "invalid_test_config", "Each command needs its own name, and `setup` is taken.");
		const values = { setup: body.setup, commands: body.commands, updatedBy: userId, updatedAt: new Date() };
		const [row] = await this.deps.db
			.insert(testConfig)
			.values({ workspaceId, repoId, ...values })
			.onConflictDoUpdate({ target: [testConfig.workspaceId, testConfig.repoId], set: values })
			.returning();
		return row!;
	}

	// ---- baselines ---------------------------------------------------------------------

	/** The branch the workspace reads a repository at, and the head it is at. */
	async mount(workspaceId: string, repoRow: RepoRow): Promise<{ branch: string; head: string | null }> {
		const [m] = await this.deps.db.select().from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoRow.id)));
		if (!m) throw new RequestError(404, "repo_not_found", `No repository ${repoRow.slug} is in this workspace.`);
		return { branch: m.branch ?? repoRow.defaultBranch, head: m.head };
	}

	dto(row: BaselineRow, slug: string, head: string | null): TestBaseline {
		return {
			id: row.id,
			repo: slug,
			branch: row.branch,
			sha: row.sha,
			status: row.status,
			failures: row.failures,
			perCommand: row.perCommand,
			error: row.error,
			startedAt: row.startedAt.toISOString(),
			finishedAt: row.finishedAt?.toISOString() ?? null,
			stale: !!head && row.sha !== head,
		};
	}

	/** The latest baseline of the workspace's branch, stale when the branch has moved past it. */
	async latest(workspaceId: string, repoRow: RepoRow): Promise<{ baseline: TestBaseline | null; configured: boolean; progress: TestRun[] }> {
		const { branch, head } = await this.mount(workspaceId, repoRow);
		const [row] = await this.deps.db
			.select()
			.from(testBaseline)
			.where(and(eq(testBaseline.workspaceId, workspaceId), eq(testBaseline.repoId, repoRow.id), eq(testBaseline.branch, branch)))
			.orderBy(desc(testBaseline.startedAt))
			.limit(1);
		return { baseline: row ? this.dto(row, repoRow.slug, head) : null, configured: !!(await this.config(workspaceId, repoRow.id)), progress: row?.status === "running" ? this.deps.testRuns.forBaseline(workspaceId, repoRow.slug) : [] };
	}

	/**
	 * The baseline at `sha`, taken now if there is none. One run per sha: a concurrent caller (here or in another API
	 * process) waits for the running one. A failed baseline is taken again only with `retry` (someone asked).
	 */
	ensure(ws: TestWorkspace, repoRow: RepoRow, sha: string, options: { retry?: boolean } = {}): Promise<BaselineRow> {
		const key = `${ws.id}:${repoRow.id}:${sha}`;
		const running = this.#taking.get(key);
		if (running) return running;
		const taking = this.#ensure(ws, repoRow, sha, options).finally(() => this.#taking.delete(key));
		this.#taking.set(key, taking);
		return taking;
	}

	async #ensure(ws: TestWorkspace, repoRow: RepoRow, sha: string, options: { retry?: boolean }): Promise<BaselineRow> {
		const { db } = this.deps;
		const config = await this.config(ws.id, repoRow.id);
		if (!config) throw noConfig(repoRow.slug);
		const runnerId = this.runnerOf(ws);
		const { branch } = await this.mount(ws.id, repoRow);
		const where = and(eq(testBaseline.workspaceId, ws.id), eq(testBaseline.repoId, repoRow.id), eq(testBaseline.sha, sha));
		const [existing] = await db.select().from(testBaseline).where(where);
		let row: BaselineRow | undefined;
		if (!existing) {
			[row] = await db.insert(testBaseline).values({ workspaceId: ws.id, repoId: repoRow.id, branch, sha, status: "running" }).onConflictDoNothing().returning();
			// Someone else started it a moment ago.
			if (!row) return this.#waitFor(ws.id, repoRow.id, sha, runBudgetMs(config));
		} else {
			if (existing.status === "ready") return existing;
			// Running elsewhere (another API process), and not given up on: wait for it.
			const abandoned = existing.status === "running" && Date.now() - existing.startedAt.getTime() > runBudgetMs(config) * 2;
			if (existing.status === "running" && !abandoned) return this.#waitFor(ws.id, repoRow.id, sha, runBudgetMs(config));
			if (existing.status === "failed" && !options.retry) return existing;
			// Taken over only if nobody else did in the meantime.
			[row] = await db
				.update(testBaseline)
				.set({ status: "running", error: null, failures: [], perCommand: [], startedAt: new Date(), finishedAt: null })
				.where(and(where, eq(testBaseline.status, existing.status), eq(testBaseline.startedAt, existing.startedAt)))
				.returning();
			if (!row) return this.#waitFor(ws.id, repoRow.id, sha, runBudgetMs(config));
		}
		this.#announce(ws.id, repoRow.slug);
		const taken = await this.#enqueue(runnerId, () => this.#take(ws, runnerId, repoRow, row!, config));
		if (taken.status === "ready") void this.recheckBlocked(ws, repoRow, taken).catch((err) => console.error(JSON.stringify({ tag: "criterion_recheck_failed", workspaceId: ws.id, repo: repoRow.slug, error: String(err instanceof Error ? err.message : err) })));
		return taken;
	}

	async #take(ws: TestWorkspace, runnerId: string, repoRow: RepoRow, row: BaselineRow, config: ConfigRow): Promise<BaselineRow> {
		const { db } = this.deps;
		let values: Partial<BaselineRow>;
		try {
			const result = await this.run(runnerId, config, { root: { workspaceId: ws.id, scope: "repo", repo: repoRow.slug }, checkout: { sha: row.sha } });
			const { perCommand, failures } = readRun(result);
			const why = unreadable(perCommand);
			// A command with no result (out of memory, a timeout, no summary) means no baseline, never "nothing fails".
			values = { status: why ? "failed" : "ready", failures: why ? [] : failures, perCommand, error: why };
		} catch (err) {
			values = { status: "failed", error: err instanceof Error ? err.message : String(err) };
		}
		const [done] = await db
			.update(testBaseline)
			.set({ ...values, finishedAt: new Date() })
			.where(eq(testBaseline.id, row.id))
			.returning();
		this.#announce(ws.id, repoRow.slug);
		return done ?? { ...row, ...values };
	}

	async #waitFor(workspaceId: string, repoId: string, sha: string, budgetMs: number): Promise<BaselineRow> {
		const until = Date.now() + budgetMs * 2;
		for (;;) {
			const [row] = await this.deps.db.select().from(testBaseline).where(and(eq(testBaseline.workspaceId, workspaceId), eq(testBaseline.repoId, repoId), eq(testBaseline.sha, sha)));
			if (!row) throw new RequestError(409, "baseline_gone", "The baseline being taken was removed.");
			if (row.status !== "running" || Date.now() > until) return row;
			await Bun.sleep(POLL_MS);
		}
	}

	/** Runs on one runner go one after the other: a suite can take a box's whole memory. */
	#enqueue<T>(runnerId: string, fn: () => Promise<T>): Promise<T> {
		const previous = this.#queues.get(runnerId) ?? Promise.resolve();
		const next = previous.catch(() => {}).then(fn);
		const settled = next.catch(() => {});
		this.#queues.set(runnerId, settled);
		void settled.then(() => {
			if (this.#queues.get(runnerId) === settled) this.#queues.delete(runnerId);
		});
		return next;
	}

	#announce(workspaceId: string, slug: string): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "tests.baseline", { workspaceId, repo: slug });
	}

	runnerOf(ws: TestWorkspace): string {
		if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so no tests can run.");
		const version = this.deps.links.version(ws.runnerId);
		if (version && compareVersions(version, TESTS_RUNNER_VERSION) < 0) throw outdated();
		return ws.runnerId;
	}

	/** `tests.run` on the runner, with the config's commands. */
	async run(runnerId: string, config: RunSpec, where: { root: { workspaceId: string; scope: "repo" | "worktree"; repo: string; container?: string }; checkout?: { sha: string; mergeBranch?: string }; origin?: "base" }): Promise<TestsRunResult> {
		try {
			return await this.deps.links.call(
				runnerId,
				"tests.run",
				{ root: where.root, setup: config.setup, commands: config.commands.map((c) => ({ name: c.name, run: c.run, format: c.format, timeoutMin: c.timeoutMin ?? 30, ...(c.dir ? { dir: c.dir } : {}) })), ...(where.checkout ? { checkout: where.checkout } : {}), ...(where.origin ? { origin: where.origin } : {}) },
				{ timeoutMs: runBudgetMs(config) },
			);
		} catch (err) {
			if (err instanceof RequestError && err.code === "unknown_method") throw outdated();
			throw err;
		}
	}

	// ---- comparing a project's checkout ------------------------------------------------

	/**
	 * Runs a project's checkout of a repository (or, with `cached`, reads its last run) and sorts the failures against
	 * the baseline at the workspace's head. A missing or stale baseline is taken first. With `criterion`, a run with
	 * no new failures but some on the base marks that criterion blocked; a clean one clears it.
	 */
	async compare(row: ContainerRow, slug: string, options: { cached?: boolean; criterion?: string } = {}): Promise<TestComparison> {
		const { db } = this.deps;
		const [ws] = await db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const [found] = await db.select({ repo, link: containerRepo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, row.id), eq(repo.slug, slug)));
		if (!ws || !found) throw new RequestError(404, "repo_not_found", `The project ${row.slug} has no checkout of ${slug} (yard worktree list shows them).`);
		const repoRow = found.repo;
		if (found.link.mode !== "worktree" || found.link.stats?.removed) throw new RequestError(409, "not_a_worktree", `${slug} is not a writable checkout in ${row.slug}; there is nothing of the project's to test.`);
		const config = await this.config(ws.id, repoRow.id);
		if (!config) throw noConfig(slug);
		const { head } = await this.mount(ws.id, repoRow);
		if (!head) throw new RequestError(409, "repo_not_ready", `The workspace's copy of ${slug} has not been fetched yet, so there is no base to compare with.`);
		const runnerId = this.runnerOf(ws);

		let refreshed = false;
		let [base] = await db.select().from(testBaseline).where(and(eq(testBaseline.workspaceId, ws.id), eq(testBaseline.repoId, repoRow.id), eq(testBaseline.sha, head)));
		if (base?.status !== "ready") {
			base = await this.ensure(ws, repoRow, head, { retry: true });
			refreshed = true;
		}
		if (base.status !== "ready") throw new RequestError(409, "no_baseline", `No baseline for ${slug} at ${short(head)}: ${base.error ?? "it could not be taken"}.`);

		let run: RunRow;
		if (options.cached) {
			const [last] = await db.select().from(testRun).where(and(eq(testRun.containerId, row.id), eq(testRun.repoId, repoRow.id))).orderBy(desc(testRun.createdAt)).limit(1);
			if (!last) throw new RequestError(404, "no_test_run", `There is no earlier run of ${slug} in ${row.slug}: run yard tests compare ${slug} without --cached.`);
			run = last;
		} else {
			const result = await this.run(runnerId, config, { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: slug } });
			const { perCommand, failures } = readRun(result);
			[run] = (await db.insert(testRun).values({ containerId: row.id, repoId: repoRow.id, head: result.head, dirty: result.dirty, baseSha: base.sha, failures, perCommand }).returning()) as [RunRow];
		}

		// Only commands with a result on both sides are compared: a baseline failure of a command that could not be
		// read here is not "fixed".
		const readable = new Set(run.perCommand.filter((c) => c.ok).map((c) => c.name));
		const cmp = compareFailures(
			base.failures.filter((f) => !f.command || readable.has(f.command)),
			run.failures,
		);
		const criterion = options.criterion ? await this.#markCriterion(row, repoRow, base, run, cmp, options.criterion) : null;
		return {
			repo: slug,
			baseline: this.dto(base, slug, head),
			head: run.head,
			dirty: run.dirty,
			perCommand: run.perCommand,
			new: cmp.new as TestFailure[],
			alsoOnBase: cmp.alsoOnBase as TestFailure[],
			fixed: cmp.fixed as TestFailure[],
			refreshedBaseline: refreshed,
			criterion,
			createdAt: run.createdAt.toISOString(),
		};
	}

	/**
	 * Runs an agent's own failing test command (`yard run`, its latest in the project's checkout of `slug`, or the
	 * latest of `command`) again at the head of the workspace's branch, in a scratch checkout, in the directory it ran
	 * in, and reads both sides with the same readers. What fails there too is the base's; the rest is new. The result
	 * is kept with the run (`TestRun.base`). Covers what `compare` cannot: commands outside the test config, and
	 * repositories without one. The setup is the test config's, or `setup`; one of them is needed, so a base without
	 * its dependencies is never read as "everything is new".
	 */
	async checkOnBase(row: ContainerRow, slug: string, options: { command?: string; setup?: string } = {}): Promise<{ repo: string; run: TestRun }> {
		return (await this.startOnBase(row, slug, options)).done;
	}

	/**
	 * Starts a run's check on the base branch and answers once it is marked `checking`, with the run as it is then;
	 * `done` is the check's result. Without `runId`, the latest failing run (of `command`). Refused (`already_checking`)
	 * while this process checks the same run.
	 */
	async startOnBase(row: ContainerRow, slug: string, options: { command?: string; setup?: string; runId?: string } = {}): Promise<{ run: TestRun; done: Promise<{ repo: string; run: TestRun }> }> {
		const { db, testRuns } = this.deps;
		const [ws] = await db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const [found] = await db.select({ repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, row.id), eq(repo.slug, slug)));
		if (!ws || !found) throw new RequestError(404, "repo_not_found", `The project ${row.slug} has no checkout of ${slug} (yard worktree list shows them).`);
		const repoRow = found.repo;
		const run = options.runId ? await testRuns.failedRun(row.id, options.runId) : await testRuns.lastFailed(row.id, slug, options.command);
		if (!run && options.runId) throw new RequestError(404, "no_test_run", "This run did not fail with its failures named, or the project no longer keeps it, so there is nothing to check on the base.");
		if (!run) {
			const which = options.command ? ` of \`${options.command}\`` : "";
			throw new RequestError(404, "no_test_run", `There is no failing run${which} in ${slug} of ${row.slug} to check: run the tests with yard run -- <command> in the checkout first, then check them on the base.`);
		}
		const setup = options.setup ?? (await this.config(ws.id, repoRow.id))?.setup ?? null;
		if (!setup) throw new RequestError(409, "no_setup", `Yard does not know how to install ${slug}'s dependencies on the base: pass --setup "<install command>" (bun install --frozen-lockfile; --setup true when it needs none), or set a test config with a setup (yard tests config set ${slug} <file.json>).`);
		const { branch, head } = await this.mount(ws.id, repoRow);
		if (!head) throw new RequestError(409, "repo_not_ready", `The workspace's copy of ${slug} has not been fetched yet, so there is no base to run on.`);
		const runnerId = this.runnerOf(ws);
		const version = this.deps.links.version(runnerId);
		if (version && compareVersions(version, BASE_CHECK_RUNNER_VERSION) < 0) throw new RequestError(409, "runner_outdated", `This workspace's computer is too old to run a command on the base: update the computer (${BASE_CHECK_RUNNER_VERSION} or newer).`);

		if (this.#onBase.has(run.id)) throw new RequestError(409, "already_checking", `This run is being checked on ${branch} already.`);
		const at = (state: TestRunBase["state"], rest: Partial<TestRunBase> = {}): TestRunBase => ({ branch, sha: head, state, alsoOnBase: [], new: [], why: null, checkedAt: new Date().toISOString(), ...rest });
		this.#onBase.add(run.id);
		const checking = await testRuns.setBase(ws.id, row.id, run.id, at("checking")).catch((err) => {
			this.#onBase.delete(run.id);
			throw err;
		});
		const done = this.#checkOnBase(ws.id, runnerId, row, slug, run, setup, head, at).finally(() => this.#onBase.delete(run.id));
		return { run: checking ?? { ...run, base: at("checking") }, done };
	}

	async #checkOnBase(workspaceId: string, runnerId: string, row: ContainerRow, slug: string, run: TestRun, setup: string, head: string, at: (state: TestRunBase["state"], rest?: Partial<TestRunBase>) => TestRunBase): Promise<{ repo: string; run: TestRun }> {
		const { testRuns } = this.deps;
		// As long again as it took here, twice over, within what one command may take.
		const tookMin = (Date.parse(run.endedAt ?? run.startedAt) - Date.parse(run.startedAt)) / 60_000;
		const command = { name: run.label, run: run.command, format: "progress" as const, timeoutMin: Math.min(120, Math.max(10, Math.ceil(tookMin * 2))), ...(run.dir ? { dir: run.dir } : {}) };
		let base: TestRunBase;
		try {
			const result = await this.#enqueue(runnerId, () => this.run(runnerId, { setup, commands: [command] }, { root: { workspaceId, scope: "repo", repo: slug }, checkout: { sha: head }, origin: "base" }));
			const ran = result.commands[0];
			if (result.setupFailed) base = at("no_result", { why: `setup: ${result.setupFailed.why}` });
			else if (!ran?.ok) base = at("no_result", { why: ran?.why ?? "no result" });
			else {
				const cmp = compareFailures(
					ran.failures,
					run.failures.map((f) => ({ kind: "test" as const, ...f })),
				);
				const named = (list: typeof cmp.new) => list.map((f) => ({ file: f.file, name: f.name }));
				// Failures past the first 50 are counted, not named: they were not compared.
				const why = run.failed > run.failures.length ? `only the first ${run.failures.length} of ${run.failed} failures are named, and only those were compared` : null;
				base = at("checked", { alsoOnBase: named(cmp.alsoOnBase), new: named(cmp.new), why });
			}
		} catch (err) {
			base = at("no_result", { why: (err instanceof Error ? err.message : String(err)).slice(0, 400) });
		}
		return { repo: slug, run: (await testRuns.setBase(workspaceId, row.id, run.id, base)) ?? { ...run, base } };
	}

	async #markCriterion(row: ContainerRow, repoRow: RepoRow, base: BaselineRow, run: RunRow, cmp: ReturnType<typeof compareFailures>, text: string): Promise<"blocked" | "clear" | "failing"> {
		const { db } = this.deps;
		const key = criterionKey(text);
		if (!key) throw new RequestError(400, "invalid_criterion", "Name the criterion with its text, as in spec.md.");
		const where = and(eq(criterionBlock.containerId, row.id), eq(criterionBlock.repoId, repoRow.id), eq(criterionBlock.criterion, key));
		let state: "blocked" | "clear" | "failing";
		// Something could not be read, or the project broke something: not the base's doing.
		if (unreadable(run.perCommand) || cmp.new.length > 0) state = "failing";
		else if (cmp.alsoOnBase.length > 0) {
			state = "blocked";
			const values = { baseSha: base.sha, failures: cmp.alsoOnBase as TestFailure[], conflict: false, recheckedSha: null, checkedAt: new Date() };
			await db
				.insert(criterionBlock)
				.values({ containerId: row.id, repoId: repoRow.id, criterion: key, ...values })
				.onConflictDoUpdate({ target: [criterionBlock.containerId, criterionBlock.repoId, criterionBlock.criterion], set: values });
		} else {
			state = "clear";
			await db.delete(criterionBlock).where(where);
		}
		void this.deps.containers.refresh(row).catch(() => {});
		return state;
	}

	// ---- blocked criteria --------------------------------------------------------------

	/** A project's blocked criteria, with the repository each is about. */
	async blocks(containerId: string): Promise<(BlockRow & { repo: string; branch: string })[]> {
		const rows = await this.deps.db
			.select({ block: criterionBlock, slug: repo.slug, base: containerRepo.base })
			.from(criterionBlock)
			.innerJoin(repo, eq(repo.id, criterionBlock.repoId))
			.leftJoin(containerRepo, and(eq(containerRepo.containerId, criterionBlock.containerId), eq(containerRepo.repoId, criterionBlock.repoId)))
			.where(eq(criterionBlock.containerId, containerId));
		return rows.map((r) => ({ ...r.block, repo: r.slug, branch: (r.base ?? "main").replace(/^origin\//, "") }));
	}

	/** Drops blocks whose criterion is no longer open (ticked, edited or removed). */
	async prune(containerId: string, openKeys: Set<string>): Promise<void> {
		for (const b of await this.blocks(containerId)) if (!openKeys.has(b.criterion)) await this.deps.db.delete(criterionBlock).where(eq(criterionBlock.id, b.id));
	}

	/**
	 * A baseline for a new sha is ready: every criterion blocked on that repository and branch is looked at again.
	 * One whose failures are all gone from the new base is run with the project's branch merged onto it; clean, it is
	 * ticked in spec.md. One whose failures remain keeps them, updated. Once per block and sha.
	 */
	async recheckBlocked(ws: TestWorkspace, repoRow: RepoRow, baseline: BaselineRow): Promise<void> {
		const { db } = this.deps;
		const rows = await db
			.select({ block: criterionBlock, ctr: container, link: containerRepo })
			.from(criterionBlock)
			.innerJoin(container, eq(container.id, criterionBlock.containerId))
			.innerJoin(containerRepo, and(eq(containerRepo.containerId, criterionBlock.containerId), eq(containerRepo.repoId, criterionBlock.repoId)))
			.where(and(eq(container.workspaceId, ws.id), eq(criterionBlock.repoId, repoRow.id), isNull(container.closedAt), isNull(container.deletedAt), ne(criterionBlock.baseSha, baseline.sha)));
		for (const { block, ctr, link } of rows) {
			// Only projects that start from this branch.
			if (link.base.replace(/^origin\//, "") !== baseline.branch) continue;
			const key = `${block.id}:${baseline.sha}`;
			if (this.#rechecks.has(key)) continue;
			const work = this.#recheck(ws, repoRow, baseline, block, ctr, link.branch).finally(() => this.#rechecks.delete(key));
			this.#rechecks.set(key, work);
			await work.catch((err) => console.error(JSON.stringify({ tag: "criterion_recheck_failed", blockId: block.id, error: String(err instanceof Error ? err.message : err) })));
		}
	}

	async #recheck(ws: TestWorkspace, repoRow: RepoRow, baseline: BaselineRow, block: BlockRow, ctr: ContainerRow, branch: string): Promise<void> {
		const { db } = this.deps;
		// Claimed for this sha, so two processes (or two triggers) re-check it once.
		const [claimed] = await db
			.update(criterionBlock)
			.set({ recheckedSha: baseline.sha })
			.where(and(eq(criterionBlock.id, block.id), or(isNull(criterionBlock.recheckedSha), ne(criterionBlock.recheckedSha, baseline.sha))))
			.returning();
		if (!claimed) return;
		const stillOnBase = compareFailures(baseline.failures, block.failures).alsoOnBase as TestFailure[];
		if (stillOnBase.length > 0) {
			await db.update(criterionBlock).set({ baseSha: baseline.sha, failures: stillOnBase, conflict: false, checkedAt: new Date() }).where(eq(criterionBlock.id, block.id));
			await this.#refresh(ctr);
			return;
		}
		const config = await this.config(ws.id, repoRow.id);
		if (!config) return;
		const runnerId = this.runnerOf(ws);
		const result = await this.#enqueue(runnerId, () => this.run(runnerId, config, { root: { workspaceId: ws.id, scope: "repo", repo: repoRow.slug }, checkout: { sha: baseline.sha, mergeBranch: branch } }));
		if (result.conflict) {
			await db.update(criterionBlock).set({ conflict: true, checkedAt: new Date() }).where(eq(criterionBlock.id, block.id));
			await this.#refresh(ctr);
			return;
		}
		const { perCommand, failures } = readRun(result);
		// No result is no verdict: the block stays as it was, and the next baseline tries again.
		if (unreadable(perCommand)) {
			await db.update(criterionBlock).set({ checkedAt: new Date() }).where(eq(criterionBlock.id, block.id));
			return;
		}
		const cmp = compareFailures(baseline.failures, failures);
		if (cmp.new.length > 0 || cmp.alsoOnBase.length > 0) {
			await db
				.update(criterionBlock)
				.set({ baseSha: baseline.sha, failures: [...cmp.new, ...cmp.alsoOnBase] as TestFailure[], conflict: false, checkedAt: new Date() })
				.where(eq(criterionBlock.id, block.id));
			await this.#refresh(ctr);
			return;
		}
		await this.#tick(ws, ctr, block, short(baseline.sha));
	}

	/** A re-check came back clean: the criterion is ticked in spec.md, its `Open:` reason goes, and its people are told. */
	async #tick(ws: TestWorkspace, ctr: ContainerRow, block: BlockRow, sha: string): Promise<void> {
		const { db, rooms } = this.deps;
		const runnerId = this.runnerOf(ws);
		const ticked = await rooms.edit(docIds.container(ws.id, ctr.slug), runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const next = tickCriterion(fragmentToMarkdown(fragment), block.criterion);
			if (next !== null) applyMarkdownToFragment(fragment, next, "yard");
			return next !== null;
		});
		await db.delete(criterionBlock).where(eq(criterionBlock.id, block.id));
		if (ticked) {
			const who = ctr.startedBy ?? ctr.createdBy;
			const fixed = block.failures.slice(0, 3).map(describeFailure).join(", ");
			const more = block.failures.length > 3 ? ` and ${block.failures.length - 3} more` : "";
			if (who) await notify(this.deps, { userId: who, workspaceId: ws.id, kind: "done", title: `Unblocked: ${block.criterion.slice(0, 80)}`, body: `Unblocked: base branch fixed ${fixed}${more} (at ${sha}). Yard re-checked the criterion and ticked it.`, href: await this.deps.containers.href(ctr) });
		}
		await this.#refresh(ctr);
	}

	async #refresh(ctr: ContainerRow): Promise<void> {
		const fresh = await this.deps.containers.byId(ctr.id);
		if (fresh) await this.deps.containers.refresh(fresh).catch(() => {});
	}

	// ---- long work for the box CLI ----------------------------------------------------

	/**
	 * Starts work the `yard` command waits for by polling `job`. Answers within `withinMs` when it can. `progress`: how
	 * far it is, as lines the command prints while it waits ("e2e: 42 of 118, 2 failed, 6 min").
	 */
	async start(work: Promise<unknown>, withinMs: number, progress?: () => string[]): Promise<unknown> {
		const id = crypto.randomUUID();
		const entry: { done: boolean; value?: unknown; error?: unknown; at: number; progress?: () => string[] } = { done: false, at: Date.now(), progress };
		this.#jobs.set(id, entry);
		work.then(
			(value) => Object.assign(entry, { done: true, value }),
			(error) => Object.assign(entry, { done: true, error }),
		);
		const late = new Promise<{ pending: true; job: string; progress: string[] }>((resolve) => {
			const timer = setTimeout(() => resolve({ pending: true, job: id, progress: progress?.() ?? [] }), withinMs);
			void work.finally(() => clearTimeout(timer)).catch(() => {});
		});
		const first = await Promise.race([work.then(() => null, () => null), late]);
		if (first) return first;
		return this.job(id);
	}

	/** Where a started job is: its result (or its error, thrown), or still pending. */
	job(id: string): unknown {
		this.#sweepJobs();
		const entry = this.#jobs.get(id);
		if (!entry) throw new RequestError(404, "job_not_found", "Yard does not know this run any more (the API restarted?). Run the command again.");
		if (!entry.done) return { pending: true, job: id, progress: entry.progress?.() ?? [] };
		this.#jobs.delete(id);
		if (entry.error) throw entry.error;
		return entry.value;
	}

	#sweepJobs(): void {
		const old = Date.now() - 6 * 3600_000;
		for (const [id, entry] of this.#jobs) if (entry.at < old) this.#jobs.delete(id);
	}
}
