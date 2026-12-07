/**
 * Re-checking criteria blocked by the base branch (`TestBaselines.recheckBlocked`), with a stubbed runner: a new clean
 * baseline ticks the criterion once however often it is triggered, failures that remain stay with their new list, a
 * conflict is said, and closed projects are left alone.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { criterionKey } from "@yard/shared";
import type { TestFailure } from "@yard/shared/contract";
import type { TestsRunResult } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, criterionBlock, org, repo, testBaseline, testConfig, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

const CRITERION = "`bun run check` passes";
const SPEC = `# Bulk select\n\n## Acceptance criteria\n\n- [ ] ${CRITERION}\n  - Open: blocked by base branch\n- [ ] Docs\n`;
const typeError = { kind: "type" as const, file: "src/bad.ts", name: "TS2322:Type 'string' is not assignable to type 'number'.", command: "types" };
const flaky = { kind: "test" as const, file: "tests/a.test.ts", name: "a > b", command: "unit" };

let t: TestApp;
const runs: { mergeBranch?: string; sha?: string }[] = [];
/** What the stubbed runner answers to the next `tests.run`. */
let answer: TestsRunResult = { head: null, dirty: false, conflict: false, setupFailed: null, commands: [] };
/** Each project's spec document, as the stubbed rooms hold it. */
const docs = new Map<string, Y.Doc>();
let edits = 0;

const ws = { id: "", orgId: "", runnerId: "rnr_stub" };
let repoRow: typeof repo.$inferSelect;

async function project(slug: string, closed = false) {
	const [row] = await t.deps.db.insert(container).values({ workspaceId: ws.id, slug, title: slug, instructions: slug, status: "ready", closedAt: closed ? new Date() : null }).returning();
	await t.deps.db.insert(containerRepo).values({ containerId: row!.id, repoId: repoRow.id, mode: "worktree", branch: `ctr/${slug}`, base: "origin/main" });
	const doc = new Y.Doc();
	applyMarkdownToFragment(doc.getXmlFragment("spec"), SPEC, "test");
	docs.set(`${ws.id}:${slug}`, doc);
	return row!;
}

async function block(containerId: string, failures: TestFailure[] = [typeError], baseSha = "a".repeat(40)) {
	const [row] = await t.deps.db.insert(criterionBlock).values({ containerId, repoId: repoRow.id, criterion: criterionKey(CRITERION), baseSha, failures }).returning();
	return row!;
}

async function baseline(sha: string, failures: TestFailure[]) {
	const [row] = await t.deps.db.insert(testBaseline).values({ workspaceId: ws.id, repoId: repoRow.id, branch: "main", sha, status: "ready", failures, finishedAt: new Date() }).returning();
	return row!;
}

const specOf = (slug: string) => fragmentToMarkdown(docs.get(`${ws.id}:${slug}`)!.getXmlFragment("spec"));
const blockOf = async (id: string) => (await t.deps.db.select().from(criterionBlock).where(eq(criterionBlock.id, id)))[0] ?? null;

beforeAll(async () => {
	t = await createTestApp();
	const [o] = await t.deps.db.insert(org).values({ slug: "northport", name: "Northport" }).returning();
	const [w] = await t.deps.db.insert(workspace).values({ orgId: o!.id, slug: "assets", name: "Assets" }).returning();
	Object.assign(ws, { id: w!.id, orgId: o!.id });
	[repoRow] = (await t.deps.db.insert(repo).values({ orgId: o!.id, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning()) as [typeof repo.$inferSelect];
	await t.deps.db.insert(workspaceRepo).values({ workspaceId: ws.id, repoId: repoRow.id, status: "ready", head: "a".repeat(40) });
	await t.deps.db.insert(testConfig).values({ workspaceId: ws.id, repoId: repoRow.id, commands: [{ name: "unit", run: "bun test", format: "bun-test", timeoutMin: 5 }, { name: "types", run: "tsc", format: "tsc", timeoutMin: 5 }] });

	// The runner: online, new enough, and answering `tests.run` from `answer`.
	const links = t.deps.links;
	links.isOnline = () => true;
	links.version = () => "0.18.0";
	links.call = (async (_runnerId: string, method: string, params: { checkout?: { sha: string; mergeBranch?: string } }) => {
		if (method !== "tests.run") throw new Error(`unexpected ${method}`);
		runs.push({ sha: params.checkout?.sha, mergeBranch: params.checkout?.mergeBranch });
		// Slow enough for a second trigger to arrive while the first is running.
		await Bun.sleep(30);
		return answer;
	}) as never;
	t.deps.rooms.edit = (async (docId: string, _runnerId: string, change: (doc: Y.Doc) => unknown) => {
		const [, wsId, slug] = /^ctr:([^:]+):(.+)$/.exec(docId) ?? [];
		edits++;
		return change(docs.get(`${wsId}:${slug}`)!);
	}) as never;
	t.deps.containers.refresh = (async (row: typeof container.$inferSelect) => row) as never;
});

afterAll(async () => {
	await t?.close();
});

describe("re-checking blocked criteria when the base branch moves", () => {
	test("a clean run on the fixed base ticks the criterion once, however often it is triggered", async () => {
		const row = await project("bulk-select");
		const b = await block(row.id);
		const fixed = await baseline("b".repeat(40), []);
		answer = { head: fixed.sha, dirty: true, conflict: false, setupFailed: null, commands: [{ name: "unit", exit: 0, ok: true, failures: [], oomKilled: false, why: null, tail: "" }, { name: "types", exit: 0, ok: true, failures: [], oomKilled: false, why: null, tail: "" }] };
		runs.length = 0;
		edits = 0;
		await Promise.all([t.deps.testBaselines.recheckBlocked(ws, repoRow, fixed), t.deps.testBaselines.recheckBlocked(ws, repoRow, fixed)]);
		await t.deps.testBaselines.recheckBlocked(ws, repoRow, fixed);
		expect(runs).toEqual([{ sha: fixed.sha, mergeBranch: "ctr/bulk-select" }]);
		expect(edits).toBe(1);
		expect(specOf("bulk-select")).toContain(`- [x] ${CRITERION}`);
		expect(specOf("bulk-select")).not.toContain("blocked by base branch");
		expect(await blockOf(b.id)).toBeNull();
	});

	test("failures that remain on the new base keep the criterion blocked, with the updated list, without a run", async () => {
		const row = await project("dark-mode");
		const b = await block(row.id, [typeError, flaky]);
		const moved = await baseline("c".repeat(40), [flaky]);
		runs.length = 0;
		await t.deps.testBaselines.recheckBlocked(ws, repoRow, moved);
		expect(runs).toEqual([]);
		expect(await blockOf(b.id)).toMatchObject({ baseSha: moved.sha, failures: [flaky], conflict: false });
		expect(specOf("dark-mode")).toContain(`- [ ] ${CRITERION}`);
	});

	test("a project branch that does not merge onto the new base says so on the badge", async () => {
		const row = await project("tags");
		const b = await block(row.id);
		const moved = await baseline("d".repeat(40), []);
		answer = { head: moved.sha, dirty: false, conflict: true, setupFailed: null, commands: [] };
		await t.deps.testBaselines.recheckBlocked(ws, repoRow, moved);
		expect(await blockOf(b.id)).toMatchObject({ conflict: true, recheckedSha: moved.sha });
		expect(specOf("tags")).toContain(`- [ ] ${CRITERION}`);
	});

	test("an older runner is told to update", async () => {
		t.deps.links.version = () => "0.14.0";
		try {
			await expect(t.deps.testBaselines.ensure(ws, repoRow, "f".repeat(40))).rejects.toMatchObject({ status: 409, code: "runner_outdated", message: expect.stringContaining("update the computer (0.18.0 or newer) to use test baselines") });
		} finally {
			t.deps.links.version = () => "0.18.0";
		}
	});

	test("closed projects are not re-checked", async () => {
		const row = await project("old-work", true);
		const b = await block(row.id);
		const moved = await baseline("e".repeat(40), []);
		runs.length = 0;
		await t.deps.testBaselines.recheckBlocked(ws, repoRow, moved);
		expect(runs.filter((r) => r.mergeBranch === "ctr/old-work")).toEqual([]);
		expect(await blockOf(b.id)).toMatchObject({ recheckedSha: null });
	});
});
