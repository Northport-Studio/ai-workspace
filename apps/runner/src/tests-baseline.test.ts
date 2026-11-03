/**
 * Test baselines (docs/public/test-baselines.md), through the real API, a real runner and the `yard tests` command in
 * a project's box: a repository whose `main` has a failing test and a type error, a baseline listing exactly those, a
 * project that adds a failure, a run killed at the memory limit, `main` moving (stale, taken once), and a criterion
 * blocked by the base branch that is re-checked and ticked once `main` is fixed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import type { Container, TestBaselineView, TestRun } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { type FakeGithub, startFakeGithub } from "@yard/shared/testing";
import type { BoxSpec } from "./box/driver.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const YARD = join(ROOT, "docker", "box", "yard.ts");
const TSC = join(ROOT, "node_modules", ".bin", "tsc");
const BUN = process.execPath;

const FILES: Record<string, string> = {
	"package.json": JSON.stringify({ name: "atlas", private: true, type: "module" }),
	"tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: "esnext", target: "es2022", moduleResolution: "bundler", types: [] }, include: ["src"] }),
	"src/ok.ts": "export const ok: number = 1;\n",
	"src/bad.ts": 'export const n: number = "text";\n',
	"tests/math.test.ts": 'import { expect, test } from "bun:test";\ntest("adds", () => { expect(1 + 1).toBe(2); });\ntest("broken on main", () => { expect(1).toBe(2); });\n',
};
const CONFIG = {
	setup: null,
	commands: [
		{ name: "unit", run: `${BUN} test ./tests`, format: "bun-test", timeoutMin: 5 },
		{ name: "types", run: `${TSC} --noEmit -p .`, format: "tsc", timeoutMin: 5 },
	],
};
/**
 * The command killed at the memory limit. By default it SIGKILLs itself (exit 137, as the kernel's OOM killer leaves
 * it); with YARD_TEST_REAL_OOM=1 it allocates until the box's cgroup `memory.max` really kills it, which needs a
 * memory-limited box and briefly uses all of it. `oom_score_adj` makes the kernel pick it over the API and runner.
 */
const OOM_RUN = process.env.YARD_TEST_REAL_OOM
	? `echo 'partial output'; echo 1000 > /proc/self/oom_score_adj; exec ${BUN} -e 'const a = []; for (;;) a.push(Buffer.alloc(256 * 1024 * 1024, 1));'`
	: "echo 'partial output'; kill -9 $$";
const CRITERION = "`bun run check` passes";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let atlasId: string;
let bareDir: string;
let runner: { runnerId: string; test: TestRunner };
let project: Container;
let box: BoxSpec;
let session: string;
const releases: (() => void)[] = [];
/** Every `tests.run` the API asked the runner for. */
const runs: { checkout?: { sha: string; mergeBranch?: string } }[] = [];

/** `yard …` in the project's box, as an agent runs it. */
async function yard(...args: string[]): Promise<{ code: number; out: string; err: string }> {
	return yardIn(undefined, ...args);
}

/** `yard …` in a directory of the box, as an agent runs it there. */
async function yardIn(cwd: string | undefined, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
	const proc = Bun.spawn([BUN, YARD, ...args], { cwd, env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir }, stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err };
}

/** A commit on GitHub's `main`, then the workspace fetches it as a push webhook would make it. */
async function pushMain(files: Record<string, string | null>, options: { sync?: boolean } = {}): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), "yard-push-"));
	const git = async (...args: string[]) => {
		const p = Bun.spawn(["git", "-c", "user.name=Seed", "-c", "user.email=seed@example.com", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
		const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
		if (code !== 0) throw new Error(`git ${args.join(" ")}: ${err}`);
		return out.trim();
	};
	await git("clone", "-q", bareDir, ".");
	for (const [path, content] of Object.entries(files)) {
		if (content === null) rmSync(join(dir, path));
		else writeFileSync(join(dir, path), content);
	}
	await git("add", "-A");
	await git("commit", "-qm", "change main");
	await git("push", "-q", "origin", "main");
	const sha = await git("rev-parse", "HEAD");
	if (options.sync !== false) await stack.api.deps.repos.syncPushed("northport/atlas", "main");
	return sha;
}

const baselineView = () => alex.json<TestBaselineView>(`/v1/workspaces/${wsId}/repos/atlas/tests/baseline`);
const worktree = () => join(runner.test.runner.account(wsId).home, project.slug, "atlas");
const container = () => alex.json<Container>(`/v1/containers/${project.id}`);
const specText = () => stack.api.deps.rooms.read(docIds.container(wsId, project.slug), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	bareDir = (await gh.addRepo("northport/atlas", { files: FILES })).dir;
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Bulk select", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	await until(async () => (await container()).status === "draft", 30_000, "the draft");
	project = await container();

	box = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), project.slug);
	releases.push(runner.test.runner.boxCli.hold(box));
	mkdirSync(join(box.runDir, "cli"), { recursive: true });
	// A terminal's session holds only while the terminal it names is open.
	stack.api.deps.terminals.add({ id: "trm_test", workspaceId: wsId, container: project.slug, runnerId: "", title: "test", userId: alex.id, shared: false });
	session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: project.slug, kind: "terminal", ref: "trm_test", ttlMs: 30 * 60_000 });

	const links = stack.api.deps.links;
	const call = links.call.bind(links);
	links.call = ((runnerId: string, method: string, params: any, options?: { timeoutMs?: number }) => {
		if (method === "tests.run") runs.push({ checkout: params.checkout });
		return call(runnerId, method as never, params as never, options);
	}) as typeof links.call;
}, 120_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
	gh?.stop();
});

describe("test baselines", () => {
	test("without a test config there is no baseline, and Yard asks for one", async () => {
		expect(await baselineView()).toEqual({ baseline: null, configured: false, progress: [] });
		const res = await yard("tests", "compare", "atlas");
		expect(res.code).not.toBe(0);
		expect(res.err).toContain("Yard has no test config for atlas");
		const file = join(mkdtempSync(join(tmpdir(), "yard-tests-")), "tests.json");
		writeFileSync(file, JSON.stringify(CONFIG));
		const set = await yard("tests", "config", "set", "atlas", file);
		expect(set.out).toContain("Saved the test config of atlas: unit (bun-test), types (tsc).");
	});

	test("the baseline lists exactly what fails on main, with its sha and time, in the API", async () => {
		const res = await yard("tests", "baseline", "atlas");
		expect(res.code).toBe(0);
		const { baseline } = await baselineView();
		const [mount] = (await alex.json<{ repos: { head: string | null }[] }>(`/v1/workspaces/${wsId}/repos`)).repos;
		expect(baseline).toMatchObject({ status: "ready", branch: "main", sha: mount!.head!, stale: false, error: null });
		expect(baseline!.failures).toEqual([
			{ kind: "test", file: "tests/math.test.ts", name: "broken on main", command: "unit" },
			{ kind: "type", file: "src/bad.ts", name: "TS2322:Type 'string' is not assignable to type 'number'.", command: "types" },
		]);
		expect(Date.parse(baseline!.finishedAt!)).toBeGreaterThanOrEqual(Date.parse(baseline!.startedAt));
		expect(res.out).toContain(`atlas · main@${mount!.head!.slice(0, 7)}: 2 failing (unit 1, types 1)`);
		// Taken in a scratch checkout that is gone again: nothing was written into the worktree.
		expect(existsSync(join(runner.test.runner.account(wsId).home, ".yard", "run", "tests", "atlas", "wt"))).toBe(false);
	}, 60_000);

	test("a worktree that adds a failing test has 1 new failure and 2 that also fail on main; fixed, 0 new", async () => {
		writeFileSync(join(worktree(), "tests", "notes.test.ts"), 'import { expect, test } from "bun:test";\ntest("keeps a title", () => { expect("a").toBe("b"); });\n');
		const broken = await yard("tests", "compare", "atlas");
		expect(broken.code).toBe(1);
		expect(broken.out).toMatch(/atlas · base main@[0-9a-f]{7} \(baseline .+, 2 failing\)/);
		expect(broken.out).toContain("New failures (1):        tests/notes.test.ts › keeps a title");
		expect(broken.out).toContain("Also fail on main (2):   tests/math.test.ts › broken on main");
		expect(broken.out).toContain("src/bad.ts › TS2322: Type 'string' is not assignable to type 'number'.");
		expect(broken.out).toContain("Fixed vs. main (0)");
		// The run was told command by command while it went: the project keeps each one's result, read from its output.
		const told = (await container()).testRuns.filter((r) => r.origin === "compare");
		expect(told.find((r) => r.label === "unit")).toMatchObject({ repo: "atlas", command: `${BUN} test ./tests`, state: "failed", tool: "bun-test", source: "output", passed: 1, failed: 2, total: 3, totalKind: "exact" });
		expect(told.find((r) => r.label === "types")).toMatchObject({ state: "failed", source: "activity", passed: 0, failed: 0, total: null });
		// --cached reads that run again without running anything.
		const before = runs.length;
		const cached = JSON.parse((await yard("tests", "compare", "atlas", "--cached", "--json")).out);
		expect(runs.length).toBe(before);
		expect(cached.data.new).toHaveLength(1);

		rmSync(join(worktree(), "tests", "notes.test.ts"));
		const fixed = await yard("tests", "compare", "atlas");
		expect(fixed.code).toBe(0);
		expect(fixed.out).toContain("New failures (0)");
		expect(fixed.out).toContain("Also fail on main (2)");
	}, 60_000);

	test("a failing yard run outside the test config is run again on the base: what fails there too, and what is new", async () => {
		// Followed as while a turn runs in the box.
		releases.push(runner.test.runner.testRuns.hold(box));
		const before = await yard("tests", "base", "atlas", "--setup", "true");
		expect(before.code).not.toBe(0);
		expect(before.err).toContain("There is no failing run in atlas of");
		// In a subdirectory, with a command that is not in the test config: one failure the base has, one of the project's.
		writeFileSync(join(worktree(), "tests", "notes.test.ts"), 'import { expect, test } from "bun:test";\ntest("keeps a title", () => { expect("a").toBe("b"); });\n');
		const ran = await yardIn(join(worktree(), "tests"), "run", "--", `${BUN} test ./math.test.ts ./notes.test.ts`);
		expect(ran.code).toBe(1);
		await until(async () => (await container()).testRuns.some((r) => r.origin === "agent" && r.state === "failed"), 10_000, "the agent's run");
		expect((await container()).testRuns.find((r) => r.origin === "agent")).toMatchObject({ repo: "atlas", dir: "tests", failed: 2 });

		const noSetup = await yard("tests", "base", "atlas");
		expect(noSetup.code).not.toBe(0);
		expect(noSetup.err).toContain("Yard does not know how to install atlas's dependencies on the base");

		// Its commands report as a base check, so the repository block never reads "Taking test baseline" for them.
		const told: TestRun["origin"][] = [];
		stack.api.deps.testRuns.changed.push((_ws, containerId, _runs, run) => {
			if (containerId === null) told.push(run.origin);
		});
		const res = await yard("tests", "base", "atlas", "--setup", "true");
		stack.api.deps.testRuns.changed.pop();
		expect(told.length).toBeGreaterThan(0);
		expect(new Set(told)).toEqual(new Set(["base"]));
		expect(res.code).toBe(1);
		expect(res.out).toMatch(/atlas · ran `.+ test \.\/math\.test\.ts \.\/notes\.test\.ts` in tests on main@[0-9a-f]{7} \(here: 2 failed/);
		expect(res.out).toContain("New failures (1):        notes.test.ts › keeps a title");
		expect(res.out).toContain("Also fail on main (1):   math.test.ts › broken on main");
		// Kept with the run, for the project's list and the next turn.
		const kept = (await container()).testRuns.find((r) => r.origin === "agent");
		expect(kept!.base).toMatchObject({ branch: "main", state: "checked", new: [{ file: "notes.test.ts", name: "keeps a title" }], alsoOnBase: [{ file: "math.test.ts", name: "broken on main" }], why: null });
		// Run at the base commit in a scratch checkout, never in the worktree.
		expect(runs.at(-1)!.checkout?.sha).toBe(kept!.base!.sha);

		// "Check on main" on the run's row in the chat: the same check, started by a person.
		const checkOnMain = (runId: string) => alex.request(`/v1/containers/${project.id}/test-runs/${runId}/base`, { method: "POST" });
		expect((await checkOnMain("run_none")).status).toBe(404);
		const refused = await checkOnMain(kept!.id);
		expect(refused.status).toBe(409);
		expect(((await refused.json()) as { code: string }).code).toBe("no_setup");
		await alex.json(`/v1/workspaces/${wsId}/repos/atlas/tests/config`, { method: "PUT", json: { ...CONFIG, setup: "true" } });
		const started = await checkOnMain(kept!.id);
		expect(started.status).toBe(200);
		expect(((await started.json()) as TestRun).base).toMatchObject({ branch: "main", state: "checking" });
		const checkedAt = kept!.base!.checkedAt;
		await until(async () => {
			const base = (await container()).testRuns.find((r) => r.id === kept!.id)?.base;
			return base?.state === "checked" && base.checkedAt !== checkedAt;
		}, 30_000, "the check on main");
		expect((await container()).testRuns.find((r) => r.id === kept!.id)!.base).toMatchObject({ new: [{ file: "notes.test.ts", name: "keeps a title" }], alsoOnBase: [{ file: "math.test.ts", name: "broken on main" }] });
		await alex.json(`/v1/workspaces/${wsId}/repos/atlas/tests/config`, { method: "PUT", json: CONFIG });
		rmSync(join(worktree(), "tests", "notes.test.ts"));
	}, 90_000);

	test("compare --for with only the base's failures blocks the criterion, shown with its failures", async () => {
		await stack.api.deps.rooms.edit(docIds.container(wsId, project.slug), runner.runnerId, (doc) => applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), `# Bulk select\n\n## Acceptance criteria\n\n- [x] Parsers\n- [ ] ${CRITERION}\n  - Open: blocked by base branch\n- [ ] Docs\n  - Open: later\n`, "test"));
		const res = await yard("tests", "compare", "atlas", "--for", CRITERION);
		expect(res.code).toBe(0);
		expect(res.out).toContain("Criterion: blocked by base branch.");
		await until(async () => !!(await container()).criteria.open.find((c) => c.blocked), 10_000, "the blocked criterion");
		const open = (await container()).criteria.open;
		expect(open[0]).toMatchObject({ text: CRITERION, reason: "blocked by base branch", blocked: { repo: "atlas", branch: "main", count: 2, conflict: false } });
		expect(open[0]!.blocked!.failures.map((f) => f.name)).toEqual(["broken on main", "TS2322:Type 'string' is not assignable to type 'number'."]);
		expect(open[1]).toMatchObject({ text: "Docs", reason: "later", blocked: null });
	}, 60_000);

	test("after main moves the baseline is stale, and the new one is taken once for two concurrent triggers", async () => {
		const hooks = stack.api.deps.repos.headChanged.splice(0);
		const sha = await pushMain({ "src/bad.ts": "export const n: number = 1;\n" });
		stack.api.deps.repos.headChanged.push(...hooks);
		const stale = (await baselineView()).baseline!;
		expect(stale.stale).toBe(true);
		expect(stale.sha).not.toBe(sha);

		const before = runs.filter((r) => r.checkout?.sha === sha && !r.checkout.mergeBranch).length;
		expect(before).toBe(0);
		// The block menu's refresh, the CLI and two fetch hooks, all at once.
		const { repo } = await import("../../api/src/db/schema/index.ts");
		const atlas = (await stack.api.deps.db.select().from(repo)).find((r) => r.id === atlasId);
		const ws = { id: wsId, orgId: atlas!.orgId, runnerId: runner.runnerId };
		const [viaApi, viaCli] = await Promise.all([alex.json<TestBaselineView>(`/v1/workspaces/${wsId}/repos/atlas/tests/baseline`, { method: "POST" }), yard("tests", "baseline", "atlas"), stack.api.deps.testBaselines.ensure(ws, atlas!, sha), stack.api.deps.testBaselines.ensure(ws, atlas!, sha)]);
		expect(viaApi.baseline!.sha).toBe(sha);
		expect(viaCli.code).toBe(0);
		await until(async () => (await baselineView()).baseline?.status === "ready", 30_000, "the new baseline");
		expect(runs.filter((r) => r.checkout?.sha === sha && !r.checkout.mergeBranch)).toHaveLength(1);
		expect((await baselineView()).baseline).toMatchObject({ sha, stale: false, failures: [{ kind: "test", name: "broken on main" }] });
	}, 90_000);

	test("a criterion whose failures remain on the new base stays blocked with the updated list", async () => {
		await until(async () => (await container()).criteria.open[0]?.blocked?.count === 1, 30_000, "the re-check");
		const blocked = (await container()).criteria.open[0]!.blocked!;
		expect(blocked.failures.map((f) => f.name)).toEqual(["broken on main"]);
		expect(blocked.baseSha).toBe((await baselineView()).baseline!.sha);
		expect((await specText())).toContain(`- [ ] ${CRITERION}`);
	}, 60_000);

	test("once main is fixed the criterion is re-checked on the new base and ticked, once", async () => {
		const sha = await pushMain({ "tests/math.test.ts": 'import { expect, test } from "bun:test";\ntest("adds", () => { expect(1 + 1).toBe(2); });\n' });
		await until(async () => (await specText()).includes(`- [x] ${CRITERION}`), 60_000, "the tick");
		const spec = await specText();
		expect(spec).not.toContain("blocked by base branch");
		expect(spec).toContain("- [ ] Docs\n  - Open: later");
		expect(runs.filter((r) => r.checkout?.sha === sha && r.checkout.mergeBranch === project.repos[0]!.branch)).toHaveLength(1);
		const notes = await alex.json<{ notifications: { title: string; body: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.body.startsWith("Unblocked: base branch fixed tests/math.test.ts › broken on main"))).toBe(true);
		await until(async () => (await container()).criteria.open.every((c) => !c.blocked), 10_000, "the block gone");
	}, 90_000);

	test("a run killed at the memory limit says out of memory and is no baseline, never nothing fails", async () => {
		await alex.json(`/v1/workspaces/${wsId}/repos/atlas/tests/config`, { method: "PUT", json: { setup: null, commands: [{ name: "big", run: OOM_RUN, format: "bun-test", timeoutMin: 5 }] } });
		await pushMain({ "README.md": "# atlas, again\n" });
		await until(async () => (await baselineView()).baseline?.status === "failed", 30_000, "the failed baseline");
		const { baseline } = await baselineView();
		expect(baseline!.failures).toEqual([]);
		expect(baseline!.error).toMatch(/^big: killed: out of memory \(limit /);
		expect(baseline!.perCommand).toEqual([{ name: "big", exit: 137, ok: false, count: 0, oomKilled: true, why: expect.stringContaining("out of memory") }]);
		const res = await yard("tests", "baseline", "atlas");
		expect(res.code).toBe(1);
		expect(res.out).toContain("no baseline — big: killed: out of memory");
		const compared = await yard("tests", "compare", "atlas");
		expect(compared.code).not.toBe(0);
		expect(compared.err).toContain("No baseline for atlas");
	}, 90_000);
	test("a baseline that takes long says how far each command is while it runs, in the command's output and in the API", async () => {
		// A suite in a tool's own words (TAP here), slow enough for the `yard` command to be told to wait.
		const slow = 'echo "TAP version 13"; echo "1..3"; echo "ok 1 - one"; echo "not ok 2 - two"; sleep 24; echo "ok 3 - three"';
		await alex.json(`/v1/workspaces/${wsId}/repos/atlas/tests/config`, { method: "PUT", json: { setup: null, commands: [{ name: "e2e", run: slow, format: "bun-test", timeoutMin: 5 }] } });
		const events: { repo: string; progress?: { label: string; passed: number }[] }[] = [];
		stack.api.deps.broker.subscribe(`ws:${wsId}`, {
			send: (text: string) => {
				const event = JSON.parse(text) as { name: string; payload: (typeof events)[number] };
				if (event.name === "tests.baseline") events.push(event.payload);
			},
		} as never);
		const res = yard("tests", "baseline", "atlas");
		await until(async () => (await baselineView()).progress[0]?.failed === 1, 20_000, "the running command's counts");
		const { baseline, progress } = await baselineView();
		expect(baseline!.status).toBe("running");
		expect(progress).toMatchObject([{ label: "e2e", origin: "baseline", repo: "atlas", state: "running", tool: "tap", passed: 1, failed: 1, total: 3, totalKind: "exact", failures: [{ name: "two" }] }]);
		expect(events.some((e) => e.repo === "atlas" && e.progress?.[0]?.label === "e2e" && e.progress[0].passed === 1)).toBe(true);
		const done = await res;
		expect(done.err).toContain("Taking the baseline of atlas…");
		expect(done.err).toMatch(/ {2}e2e: 2 of 3, 1 failed, \d+ s/);
		// Over: nothing is said to run any more.
		expect((await baselineView()).progress).toEqual([]);
	}, 90_000);
});
