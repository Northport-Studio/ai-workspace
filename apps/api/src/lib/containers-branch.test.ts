import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, containerRepo, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * A branch is checked out in one project only, since git checks a branch out in one place only. A closed project
 * is not holding its branch any more (closing removes its worktrees), so another project may work on it; reopening
 * the closed one is then refused until that project is closed.
 */
let t: TestApp;
let ws: typeof workspace.$inferSelect;
let r: typeof repo.$inferSelect;
let userId: string;
const calls: string[] = [];

async function project(slug: string, branch: string, closed: boolean) {
	const { db } = t.deps;
	const [row] = await db.insert(container).values({ workspaceId: ws.id, slug, title: slug, instructions: slug, status: "ready", createdBy: userId, closedAt: closed ? new Date() : null }).returning();
	await db.insert(containerRepo).values({ containerId: row!.id, repoId: r.id, mode: "worktree", branch, base: "origin/main" });
	return row!;
}
// biome-ignore lint/suspicious/noExplicitAny: the private check, as creating a project on an existing branch runs it
const workOn = (branch: string) => (t.deps.containers as any).branchToWorkOn(ws, { id: userId }, r, "main", branch, "worktree") as Promise<string>;
const refusal = (p: Promise<unknown>) => p.then(() => null, (err: { code?: string; message: string }) => ({ code: err.code, message: err.message }));

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	const owner = await t.signUp("branches@northport.dev", "Owner");
	userId = owner.id;
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [run] = await db.insert(runner).values({ scope: "org", orgId: org.id, name: "box-01", tokenHash: "h-box-01", version: "0.66.0" }).returning();
	ws = (await db.insert(workspace).values({ orgId: org.id, slug: "studio", name: "Studio", status: "ready", runnerId: run!.id, createdBy: owner.id }).returning())[0]!;
	r = (await db.insert(repo).values({ orgId: org.id, slug: "app", fullName: "northport/app", cloneUrl: "https://github.com/northport/app.git" }).returning())[0]!;
	await db.insert(workspaceRepo).values({ workspaceId: ws.id, repoId: r.id, status: "ready", head: "1111111" });
	t.deps.repos.readToken = async () => null;
	t.deps.repos.sync = async () => {};
	t.deps.links.isOnline = () => true;
	t.deps.links.call = (async (_runner: string, method: string) => {
		calls.push(method);
		if (method === "repo.branches") return { branches: ["main", "ctr/billing", "ctr/search", "ctr/free"] };
		if (method === "container.reopen") return { ok: true };
		// Setting a made project up runs in the background: the tests read its rows only.
		if (method.startsWith("container.") || method.startsWith("sheet") || method.startsWith("doc")) throw new Error("not in this test");
		throw new Error(`the stand-in runner has no ${method}`);
	}) as typeof t.deps.links.call;
}, 60_000);
afterAll(() => t.close());

describe("a branch in one project only", () => {
	test("an open project holds its branch", async () => {
		await project("search", "ctr/search", false);
		expect(await refusal(workOn("ctr/search"))).toMatchObject({ code: "branch_in_use", message: expect.stringContaining("“search” already works on ctr/search") });
	});

	test("a closed project does not: its branch can be worked on again, and reopening it waits until that project is closed", async () => {
		const archived = await project("billing", "ctr/billing", true);
		expect(await workOn("ctr/billing")).toBe("ctr/billing");

		const taker = await project("billing-2", "ctr/billing", false);
		expect(await refusal(workOn("ctr/billing"))).toMatchObject({ code: "branch_in_use" });
		calls.length = 0;
		expect(await refusal(t.deps.containers.reopen(archived, { id: userId } as never))).toMatchObject({ code: "branch_in_use", message: expect.stringContaining("“billing-2” works on ctr/billing") });
		expect(calls).not.toContain("container.reopen");

		await t.deps.db.update(container).set({ closedAt: new Date() }).where(eq(container.id, taker.id));
		const back = await t.deps.containers.reopen(archived, { id: userId } as never);
		expect(back.closedAt).toBeNull();
		expect(calls).toContain("container.reopen");
	});
});

/** A read-only checkout reads a branch: any branch on `origin`, checked out detached, with no branch or pull request of its own. */
describe("a read-only checkout at a chosen branch", () => {
	const make = (repos: { mode: "worktree" | "readonly"; branch?: string }[]) =>
		t.deps.containers.create(ws, { id: userId } as never, { instructions: "Read it", start: false, flow: "direct", blockIds: [], attachments: [], repos: repos.map((x) => ({ repoId: r.id, ...x })) } as never);
	const rowsOf = (containerId: string) => t.deps.db.select().from(containerRepo).where(eq(containerRepo.containerId, containerId));

	test("read-only with a branch is stored read-only at that branch", async () => {
		const made = await make([{ mode: "readonly", branch: "ctr/billing" }]);
		expect(await rowsOf(made.id)).toMatchObject([{ mode: "readonly", branch: "ctr/billing", base: "origin/ctr/billing", prNumber: null }]);
	});

	test("read-only without a branch reads the workspace's", async () => {
		const made = await make([{ mode: "readonly" }]);
		expect(await rowsOf(made.id)).toMatchObject([{ mode: "readonly", branch: "main", base: "origin/main" }]);
	});

	test("the workspace's branch, or one another project works on, may be read", async () => {
		expect(await rowsOf((await make([{ mode: "readonly", branch: "main" }])).id)).toMatchObject([{ mode: "readonly", branch: "main" }]);
		// "search" works on ctr/search (above): a worktree of it is refused, reading it is not.
		expect(await refusal(make([{ mode: "worktree", branch: "ctr/search" }]))).toMatchObject({ code: "branch_in_use" });
		expect(await rowsOf((await make([{ mode: "readonly", branch: "ctr/search" }])).id)).toMatchObject([{ mode: "readonly", branch: "ctr/search" }]);
	});

	test("a branch that is not on origin is refused", async () => {
		expect(await refusal(make([{ mode: "readonly", branch: "nope" }]))).toMatchObject({ code: "branch_not_found", message: expect.stringContaining("northport/app has no branch called nope") });
	});

	test("a worktree on an existing branch is as before", async () => {
		expect(await refusal(make([{ mode: "worktree", branch: "main" }]))).toMatchObject({ code: "branch_checked_out" });
		expect(await rowsOf((await make([{ mode: "worktree", branch: "ctr/free" }])).id)).toMatchObject([{ mode: "worktree", branch: "ctr/free", base: "origin/main" }]);
	});
});
