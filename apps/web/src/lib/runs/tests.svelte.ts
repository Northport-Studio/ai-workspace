/**
 * Runs › Tests (W45, `/[org]/[scope]/runs/tests`): three tabs. Runs are the test runs of the runs index (`kind=test`);
 * Baselines and Configs read, per project in the scope and per repository mounted in it, the latest test baseline of
 * the base branch (`test_baseline`) and how Yard runs its tests (`test_config`). Retake starts a new baseline.
 */
import type { Run, TestBaselineView, TestConfig, WorkspaceRepo } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { periodOf } from "./kpis.ts";
import type { TestsApi } from "./runs-api.ts";

export type TestsTab = "runs" | "baselines" | "configs";
export const TESTS_TABS: readonly TestsTab[] = ["runs", "baselines", "configs"];
export const tabOf = (param: string | null): TestsTab => (TESTS_TABS.includes(param as TestsTab) ? (param as TestsTab) : "runs");

export interface TestsProject {
	id: string;
	key: string;
	name: string;
}

export interface RepoTests {
	project: TestsProject;
	repo: WorkspaceRepo["repo"];
	config: TestConfig | null;
	baseline: TestBaselineView | null;
	/** Why this repository's tests could not be read. */
	error: string | null;
	/** A retake was asked and has not answered yet. */
	busy: boolean;
}

export interface TestsArgs {
	org: string | null;
	/** The projects of the scope: one in a project, every project the person can open in `all`. */
	projects: readonly TestsProject[];
	days: number;
}

/** What a baseline's row says: "Ready · 3 failing on main", "Running", "Failed: …", "Stale", "No baseline". */
export function baselineSummary(view: TestBaselineView | null): { label: string; tone: "ok" | "warn" | "danger" | "info" | "neutral" } {
	if (!view) return { label: "Not read", tone: "neutral" };
	if (!view.configured) return { label: "No test config", tone: "neutral" };
	const b = view.baseline;
	if (!b) return { label: "No baseline", tone: "neutral" };
	if (b.status === "running") return { label: "Running", tone: "info" };
	if (b.status === "failed") return { label: "Could not take", tone: "danger" };
	if (b.stale) return { label: "Stale", tone: "warn" };
	const n = b.failures.length;
	return { label: n ? `${n} failing on ${b.branch}` : `All passing on ${b.branch}`, tone: n ? "warn" : "ok" };
}

/** A test run's result: "41 passed · 2 failed". */
export function testCounts(run: Pick<Run, "testsPassed" | "testsFailed">): string {
	if (run.testsPassed === null && run.testsFailed === null) return "No results";
	return [`${run.testsPassed ?? 0} passed`, run.testsFailed ? `${run.testsFailed} failed` : ""].filter(Boolean).join(" · ");
}

export class TestsState {
	runs = $state.raw<Run[]>([]);
	repos = $state.raw<RepoTests[]>([]);
	runsLoaded = $state(false);
	reposLoaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly http: TestsApi,
		private readonly args: () => TestsArgs,
		private readonly now: () => Date = () => new Date(),
	) {}

	readonly failing: number = $derived(this.runs.filter((r) => r.status === "failed").length);

	async load(): Promise<void> {
		await Promise.all([this.loadRuns(), this.loadRepos()]);
	}

	async loadRuns(): Promise<void> {
		const { org, projects, days } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		const project = projects.length === 1 ? projects[0]!.id : undefined;
		try {
			const { runs } = await this.http.runs(org, { ...periodOf(days, this.now()), ...(project ? { project } : {}), kind: "test", limit: 100 });
			if (seq !== this.#seq) return;
			this.runs = runs;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.runsLoaded = true;
		}
	}

	async loadRepos(): Promise<void> {
		const { projects } = this.args();
		const rows = await Promise.all(
			projects.map(async (project) => {
				try {
					const repos = await this.http.repos(project.id);
					return Promise.all(repos.map((r) => this.#read(project, r.repo)));
				} catch {
					return [];
				}
			}),
		);
		this.repos = rows.flat();
		this.reposLoaded = true;
	}

	async #read(project: TestsProject, repo: WorkspaceRepo["repo"]): Promise<RepoTests> {
		try {
			// The baseline says whether the repository has a test config; with none, its config is not asked for (a 404).
			const baseline = await this.http.baseline(project.id, repo.id);
			const config = baseline.configured ? await this.http.config(project.id, repo.id) : null;
			return { project, repo, config, baseline, error: null, busy: false };
		} catch (err) {
			return { project, repo, config: null, baseline: null, error: errorText(err), busy: false };
		}
	}

	#patch(row: RepoTests, patch: Partial<RepoTests>): void {
		this.repos = this.repos.map((r) => (r.project.id === row.project.id && r.repo.id === row.repo.id ? { ...r, ...patch } : r));
	}

	/** Takes the baseline again at the branch's head. */
	async retake(row: RepoTests): Promise<void> {
		this.#patch(row, { busy: true });
		try {
			const baseline = await this.http.retake(row.project.id, row.repo.id);
			this.#patch(row, { baseline, busy: false, error: null });
		} catch (err) {
			this.#patch(row, { busy: false, error: errorText(err) });
		}
	}
}
