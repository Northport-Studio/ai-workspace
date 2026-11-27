import { afterAll, describe, expect, test } from "bun:test";
import type { TestRun } from "@yard/shared/contract";
import type { Env } from "../../env.ts";
import { pullHead, pullsRepo } from "../repos.ts";
import { findPull, listOpenPulls, openPull, rollupChecks, withBaseResults, withOpenCriteria, withRelatedPulls } from "./pulls.ts";

describe("the Open criteria section of a pull request", () => {
	const body = "From the project Bulk select.\n\n## Summary\n\nAdded bulk select.";
	const open = [{ text: "The e2e covers it", reason: "no browser here" }, { text: "Works on a phone" }];

	test("goes first, as a checklist with each reason", () => {
		const next = withOpenCriteria(body, open);
		expect(next).toStartWith("<!-- yard:criteria -->\n## Open criteria\n\n");
		expect(next).toContain("- [ ] The e2e covers it\n  - Open: no browser here\n- [ ] Works on a phone\n<!-- /yard:criteria -->\n\nFrom the project Bulk select.");
		expect(next).toEndWith("Added bulk select.");
	});

	test("lists the skipped criteria under their own heading, with the reason, also when none is open", () => {
		const next = withOpenCriteria(body, [], [{ text: "Long-press selects", reason: "touch comes later" }]);
		expect(next).toStartWith("<!-- yard:criteria -->\n## Skipped criteria\n\n");
		expect(next).toContain("- Long-press selects\n  - Skipped: touch comes later\n<!-- /yard:criteria -->");
		expect(next).not.toContain("Open criteria");
		expect(withOpenCriteria(next, [], [])).toBe(body);
	});

	test("is replaced in place, and goes when nothing is open", () => {
		const first = withOpenCriteria(body, open);
		const fewer = withOpenCriteria(first, [open[1]!]);
		expect(fewer).not.toContain("The e2e covers it");
		expect(fewer.match(/yard:criteria -->/g)).toHaveLength(2);
		expect(withOpenCriteria(fewer, [])).toBe(body);
		expect(withOpenCriteria(body, [])).toBe(body);
	});

	test("what people wrote around it is kept, and the related pull requests section too", () => {
		const edited = `${withOpenCriteria(body, open)}\n\nReviewer note: check the grid.`;
		const related = withRelatedPulls(edited, [{ fullName: "northport/design-system", number: 4, url: "https://github.com/northport/design-system/pull/4" }]);
		const next = withOpenCriteria(related, [open[0]!]);
		expect(next).toStartWith("<!-- yard:criteria -->");
		expect(next).toContain("Reviewer note: check the grid.");
		expect(next).toContain("[northport/design-system#4]");
		expect(next).not.toContain("Works on a phone");
		const cleared = withOpenCriteria(next, []);
		expect(cleared).toStartWith("From the project Bulk select.");
		expect(cleared).toContain("Reviewer note: check the grid.");
		expect(cleared).toContain("<!-- yard:related -->");
		// Someone moved the section down: it is still found and replaced, and goes back to the top.
		const moved = `${body}\n\n${withOpenCriteria("", open)}`;
		expect(withOpenCriteria(moved, [open[1]!])).toStartWith("<!-- yard:criteria -->");
		expect(withOpenCriteria(moved, [])).toBe(body);
	});
});
describe("the criteria section of a pull request for a spec that ranks its criteria", () => {
	const body = "Added bulk select.";
	const open = [
		{ text: "Partial failures list which assets failed", reason: "waits for the API step", priority: "must" as const },
		{ text: "The bulk flow passes in WebKit", reason: null, priority: "nice" as const },
		{ text: "Delete offers undo", priority: "should" as const },
	];

	test("open must-haves keep it a draft; shoulds and nice-to-haves are listed under Still open", () => {
		const next = withOpenCriteria(body, open, [], true);
		expect(next).toStartWith("<!-- yard:criteria -->\n## Open must-haves\n\nThis pull request is a draft until these must-haves");
		expect(next).toContain("- [ ] Partial failures list which assets failed\n  - Open: waits for the API step\n\n## Still open");
		expect(next).toContain("- [ ] The bulk flow passes in WebKit (nice to have)\n- [ ] Delete offers undo (should)\n<!-- /yard:criteria -->");
	});

	test("with only nice-to-haves open, it lists them without the draft section", () => {
		const next = withOpenCriteria(body, [open[1]!], [], true);
		expect(next).not.toContain("Open must-haves");
		expect(next).not.toContain("draft");
		expect(next).toContain("## Still open");
		expect(withOpenCriteria(next, [], [], true)).toBe(body);
	});
});


describe("the Failing test runs section of a pull request", () => {
	const body = "From the project Bulk select.\n\n## Summary\n\nAdded bulk select.";
	const now = Date.parse("2026-10-22T10:20:00Z");
	const a = { file: "tests/grid.test.ts", name: "selects a range" };
	const b = { file: "tests/auth.test.ts", name: "signs in" };
	const run = (over: Partial<TestRun> = {}): TestRun => ({
		id: "ctr-1:run-a",
		command: "bun test",
		label: "test",
		repo: "atlas",
		dir: "apps/api",
		origin: "agent",
		processId: null,
		source: "output",
		tool: "bun-test",
		unit: "tests",
		passed: 118,
		failed: 2,
		skipped: 0,
		total: 120,
		totalKind: "exact",
		current: null,
		failures: [a, b],
		lastLine: null,
		startedAt: "2026-10-22T10:00:00Z",
		lastReportAt: "2026-10-22T10:04:00Z",
		state: "failed",
		endedAt: "2026-10-22T10:04:00Z",
		exitCode: 1,
		...over,
	});
	const checked = run({ base: { branch: "main", sha: "abc1234def", state: "checked", new: [a], alsoOnBase: [b], why: null, checkedAt: "2026-10-22T10:10:00Z" } });

	test("names each run's result on the base branch, with the new failures and those the base has too", () => {
		const next = withBaseResults(body, [checked], now);
		expect(next).toStartWith(body);
		expect(next).toContain("<!-- yard:tests -->\n## Failing test runs\n\n");
		expect(next).toContain("- `bun test` in `apps/api`: 2 of 120 failed in 4 min. 1 new, 1 also fails on main@abc1234.\n  - New: `tests/grid.test.ts › selects a range`\n  - Also on `main`: `tests/auth.test.ts › signs in`\n<!-- /yard:tests -->");
	});

	test("says when a failed run was not checked on the base, or the check had no result", () => {
		expect(withBaseResults(body, [run()], now)).toContain("Not checked on the base branch.\n  - Failing: `tests/grid.test.ts › selects a range`, `tests/auth.test.ts › signs in`");
		const none = run({ base: { branch: "main", sha: "abc1234def", state: "no_result", new: [], alsoOnBase: [], why: "setup failed", checkedAt: "2026-10-22T10:10:00Z" } });
		expect(withBaseResults(body, [none], now)).toContain("No result on main@abc1234: setup failed.");
	});

	test("is replaced in place, goes when no run fails, and stays before the related pull requests", () => {
		const related = withRelatedPulls(body, [{ fullName: "northport/design-system", number: 4, url: "https://github.com/northport/design-system/pull/4" }]);
		const first = withBaseResults(related, [run()], now);
		expect(first.indexOf("<!-- yard:tests -->")).toBeLessThan(first.indexOf("<!-- yard:related -->"));
		const next = withBaseResults(`${first}\n\nReviewer note: check the grid.`, [checked], now);
		expect(next.match(/yard:tests -->/g)).toHaveLength(2);
		expect(next).not.toContain("Not checked");
		expect(next).toContain("Reviewer note: check the grid.");
		const cleared = withBaseResults(next, [], now);
		expect(cleared).not.toContain("yard:tests");
		expect(cleared).toContain("<!-- yard:related -->");
		expect(withBaseResults(first, [], now)).toBe(related);
		expect(withBaseResults(body, [], now)).toBe(body);
	});
});

describe("the open pull requests of a repository", () => {
	const asked: { query: string; variables: Record<string, unknown> }[] = [];
	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			asked.push((await req.json()) as { query: string; variables: Record<string, unknown> });
			const node = (number: number, rollup: string | null, extra: Record<string, unknown> = {}) => ({
				number,
				title: `PR ${number}`,
				url: `https://github.com/o/r/pull/${number}`,
				headRefName: `b${number}`,
				baseRefName: "main",
				isDraft: false,
				isCrossRepository: false,
				mergeable: "MERGEABLE",
				updatedAt: "2026-11-25T12:00:00Z",
				author: { login: "hannah" },
				commits: { nodes: [{ commit: { statusCheckRollup: rollup ? { state: rollup } : null } }] },
				...extra,
			});
			return Response.json({ data: { repository: { pullRequests: { nodes: [node(3, "FAILURE", { mergeable: "CONFLICTING" }), node(2, "EXPECTED", { isCrossRepository: true, author: null }), node(1, null, { mergeable: "UNKNOWN", isDraft: true })] } } } });
		},
	});
	const env = { GITHUB_API_URL: `http://localhost:${server.port}` } as Env;
	afterAll(() => server.stop(true));

	test("one GraphQL query lists them with mergeability and checks", async () => {
		const pulls = await listOpenPulls(env, "ghu_list", "o/r");
		expect(asked).toHaveLength(1);
		expect(asked[0]!.variables).toEqual({ owner: "o", name: "r", first: 30 });
		expect(pulls.map((p) => [p.number, p.mergeable, p.checks, p.fork, p.draft, p.author])).toEqual([
			[3, "conflicting", "failure", false, false, "hannah"],
			[2, "mergeable", "pending", true, false, null],
			[1, "unknown", null, false, true, "hannah"],
		]);
	});

	test("GitHub's rollup states", () => {
		expect(["SUCCESS", "PENDING", "EXPECTED", "FAILURE", "ERROR", null].map(rollupChecks)).toEqual(["success", "pending", "pending", "failure", "failure", null]);
	});
});

describe("a pull request from a connected fork", () => {
	const asked: { method: string; path: string; head: string | null; body: Record<string, unknown> | null }[] = [];
	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const body = req.method === "POST" ? ((await req.json()) as Record<string, unknown>) : null;
			asked.push({ method: req.method, path: url.pathname, head: url.searchParams.get("head"), body });
			// GitHub refuses a second pull request for the same head: the open one is looked up instead.
			if (req.method === "POST" && asked.filter((a) => a.method === "POST").length > 1) return Response.json({ message: "Validation Failed" }, { status: 422 });
			const pull = { number: 7, html_url: "https://github.com/upstream/atlas/pull/7", title: "Fix", state: "open", draft: false };
			return Response.json(req.method === "POST" ? pull : [pull], { status: req.method === "POST" ? 201 : 200 });
		},
	});
	const env = { GITHUB_API_URL: `http://localhost:${server.port}` } as Env;
	afterAll(() => server.stop(true));
	const fork = { fullName: "henrik/atlas", parent: "upstream/atlas", pullsToParent: true };

	test("opens on the parent, from the fork's branch", async () => {
		expect(pullsRepo(fork)).toBe("upstream/atlas");
		expect(pullHead(fork, "ctr/fix")).toBe("henrik:ctr/fix");
		const pr = await openPull(env, "ghu_fork", { fullName: pullsRepo(fork), branch: pullHead(fork, "ctr/fix"), base: "main", title: "Fix", body: "" });
		expect(pr.number).toBe(7);
		expect(asked[0]).toMatchObject({ method: "POST", path: "/repos/upstream/atlas/pulls", body: { head: "henrik:ctr/fix", base: "main" } });
	});

	test("is found again on the parent by the fork owner's branch", async () => {
		await openPull(env, "ghu_fork", { fullName: pullsRepo(fork), branch: pullHead(fork, "ctr/fix"), base: "main", title: "Fix", body: "" });
		expect(asked.at(-1)).toMatchObject({ method: "GET", path: "/repos/upstream/atlas/pulls", head: "henrik:ctr/fix" });
	});

	test("stays on the fork when it does not contribute, and on the repository itself when it is no fork", async () => {
		expect(pullsRepo({ ...fork, pullsToParent: false })).toBe("henrik/atlas");
		expect(pullHead({ ...fork, pullsToParent: false }, "ctr/fix")).toBe("ctr/fix");
		expect(pullsRepo({ fullName: "o/r", parent: null, pullsToParent: true })).toBe("o/r");
		await findPull(env, "ghu_fork", "o/r", "b1");
		expect(asked.at(-1)).toMatchObject({ path: "/repos/o/r/pulls", head: "o:b1" });
	});
});
