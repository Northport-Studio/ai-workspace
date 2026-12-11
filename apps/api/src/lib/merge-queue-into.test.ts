/**
 * The merge queue merging into another branch than each pull request's base (a staging branch), against a fake
 * GitHub: the branch is made from the base when it is missing, the pull request is retargeted to it, the worktree's
 * base follows, and a project already on that branch is not touched again.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, containerRepo, mergeQueueItem, org, repo, user, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { type MergeQueue, reportSummary } from "./merge-queue.ts";

/** What the fake GitHub was asked, as "METHOD path" with the JSON body. */
const calls: { call: string; body: unknown }[] = [];
const branches = new Set(["main"]);
const bases = new Map<number, string>();
/** Pull requests GitHub refuses to retarget, with the 422 body it answers. */
const refuse = new Map<number, unknown>();

const github = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const body = req.method === "GET" ? null : await req.json().catch(() => null);
		calls.push({ call: `${req.method} ${url.pathname}`, body });
		const ref = url.pathname.match(/^\/repos\/northport\/atlas\/git\/ref\/heads\/(.+)$/);
		if (ref) return branches.has(decodeURIComponent(ref[1]!)) ? Response.json({ object: { sha: "a".repeat(40) } }) : Response.json({ message: "Not Found" }, { status: 404 });
		if (req.method === "POST" && url.pathname === "/repos/northport/atlas/git/refs") {
			branches.add(String((body as { ref: string }).ref).replace(/^refs\/heads\//, ""));
			return Response.json({}, { status: 201 });
		}
		const pull = url.pathname.match(/^\/repos\/northport\/atlas\/pulls\/(\d+)$/);
		if (pull) {
			const number = Number(pull[1]);
			if (req.method === "PATCH" && refuse.has(number)) return Response.json(refuse.get(number), { status: 422 });
			if (req.method === "PATCH") bases.set(number, (body as { base: string }).base);
			return Response.json({ number, html_url: `https://github.com/northport/atlas/pull/${number}`, title: "t", state: "open", merged_at: null, mergeable: null, head: { ref: `ctr/p${number}`, sha: "b".repeat(40), repo: { full_name: "northport/atlas" } }, base: { ref: bases.get(number) ?? "main", sha: "c".repeat(40) } });
		}
		return Response.json({ message: "Not Found" }, { status: 404 });
	},
});

let t: TestApp;
let mq: MergeQueue;
let step: (item: unknown) => Promise<string>;
let wsRow: typeof workspace.$inferSelect;
let repoRow: typeof repo.$inferSelect;
let actor: { id: string; name: string; email: string };
let n = 0;

async function project(base = "origin/main") {
	const slug = `p${++n}`;
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsRow.id, slug, title: slug, instructions: slug, status: "done" }).returning();
	const [link] = await t.deps.db
		.insert(containerRepo)
		.values({ containerId: row!.id, repoId: repoRow.id, mode: "worktree", branch: `ctr/${slug}`, base, prNumber: n, prUrl: `https://github.com/northport/atlas/pull/${n}`, prState: "open", stats: { additions: 1, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0, aheadBase: 1, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] } })
		.returning();
	return { row: row!, link: link! };
}

const itemOf = async (containerId: string) => (await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, containerId)))[0]!;

beforeAll(async () => {
	t = await createTestApp({ GITHUB_API_URL: `http://127.0.0.1:${github.port}` });
	mq = t.deps.mergeQueue;
	// No timers: each step is called by the test.
	mq.shutdown();
	step = (item) => (mq as unknown as { step(item: unknown): Promise<string> }).step(item);
	const [o] = await t.deps.db.insert(org).values({ slug: "northport", name: "Northport" }).returning();
	[wsRow] = (await t.deps.db.insert(workspace).values({ orgId: o!.id, slug: "assets", name: "Assets", status: "ready", runnerId: await t.addRunner(o!.id) }).returning()) as [typeof workspace.$inferSelect];
	[repoRow] = (await t.deps.db.insert(repo).values({ orgId: o!.id, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning()) as [typeof repo.$inferSelect];
	const [u] = await t.deps.db.insert(user).values({ email: "alex@northport.dev", name: "Alex", passwordHash: "x" }).returning();
	actor = { id: u!.id, name: u!.name, email: u!.email };

	t.deps.links.isOnline = () => true;
	t.deps.githubUsers.actor = (async () => ({ token: "ghp_alex", author: { name: "Alex", email: "alex@northport.dev" } })) as never;
	t.deps.chats.isRunning = () => false;
	t.deps.chats.queue = (async () => []) as never;
	t.deps.containers.refresh = (async (row: unknown) => row) as never;
	t.deps.containers.announceRow = () => {};
});

afterAll(async () => {
	await t?.close();
	github.stop(true);
});

describe("queueing into a branch", () => {
	test("is stored and listed; a bad branch name is refused by the contract", async () => {
		const { row } = await project();
		await mq.enqueue(wsRow, [row.id], actor, { method: "squash", closeAfter: false, into: " staging " });
		expect((await itemOf(row.id)).into).toBe("staging");
		expect((await mq.list(wsRow.id)).items.find((i) => i.containerId === row.id)?.into).toBe("staging");
		const { MergeTargetBranch } = await import("@yard/shared/contract");
		for (const bad of ["../main", "a..b", "-x", "x/", "x.lock", "a//b", "a b"]) expect(MergeTargetBranch.safeParse(bad).success).toBe(false);
		for (const good of ["staging", "release/2026-12", "stage_1.2"]) expect(MergeTargetBranch.safeParse(good).success).toBe(true);
		await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.containerId, row.id));
	});

	test("makes the branch from the base, retargets the pull request and moves the worktree's base; then waits for GitHub", async () => {
		const { row, link } = await project();
		await mq.enqueue(wsRow, [row.id], actor, { method: "squash", closeAfter: false, into: "staging" });
		calls.length = 0;
		expect(await step(await itemOf(row.id))).toBe("wait");
		expect(calls.find((c) => c.call === "POST /repos/northport/atlas/git/refs")?.body).toEqual({ ref: "refs/heads/staging", sha: "a".repeat(40) });
		expect(calls.find((c) => c.call === `PATCH /repos/northport/atlas/pulls/${link.prNumber}`)?.body).toEqual({ base: "staging" });
		expect((await t.deps.db.select().from(containerRepo).where(eq(containerRepo.id, link.id)))[0]!.base).toBe("origin/staging");
		expect((await itemOf(row.id)).state).toBe("waiting");

		// A second project: the branch is there now, so it is only retargeted.
		const second = await project();
		await mq.enqueue(wsRow, [second.row.id], actor, { method: "squash", closeAfter: false, into: "staging" });
		calls.length = 0;
		await step(await itemOf(second.row.id));
		expect(calls.some((c) => c.call === "POST /repos/northport/atlas/git/refs")).toBe(false);
		expect(calls.find((c) => c.call === `PATCH /repos/northport/atlas/pulls/${second.link.prNumber}`)?.body).toEqual({ base: "staging" });
		await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.workspaceId, wsRow.id));
	});

	test("into a new project: the branch is made from the base, a project works on it, and its spec lists what it merges", async () => {
		const first = await project();
		const second = await project();
		await t.deps.db.update(container).set({ report: "# Bulk bar\n\n## Summary\nSelect many assets at once.\n\n## What changed\n- x" }).where(eq(container.id, first.row.id));
		const made: unknown[] = [];
		const create = t.deps.containers.create;
		t.deps.containers.create = (async (_ws: unknown, _actor: unknown, body: unknown, opts: unknown) => {
			made.push({ body, opts });
			return { id: "ctr_release", slug: "release", title: (body as { title: string }).title };
		}) as never;
		calls.length = 0;
		try {
			const result = await mq.enqueue(wsRow, [first.row.id, second.row.id], actor, { method: "squash", closeAfter: false, newProject: { title: "Release 12" } });
			const branch = result.project!.branch;
			expect(branch).toMatch(/^merge\/release-12-[a-z0-9]{1,4}$/);
			expect(result.project).toMatchObject({ id: "ctr_release", title: "Release 12" });
			expect(calls.find((c) => c.call === "POST /repos/northport/atlas/git/refs")?.body).toEqual({ ref: `refs/heads/${branch}`, sha: "a".repeat(40) });
			const { body, opts } = made[0] as { body: { start: boolean; instructions: string; repos: unknown[]; linkedItems: { id: string }[] }; opts: unknown };
			expect(opts).toEqual({ instructionsAsSpec: true });
			expect(body.start).toBe(false);
			expect(body.repos).toEqual([{ repoId: repoRow.id, mode: "worktree", branch, base: "main" }]);
			expect(body.linkedItems.map((l) => l.id)).toEqual([first.row.id, second.row.id]);
			expect(body.instructions).toContain(`1. **${first.row.title}** — ${first.link.prUrl}\n   Select many assets at once.`);
			expect(body.instructions).toContain(`2. **${second.row.title}** — ${second.link.prUrl}`);
			expect((await itemOf(first.row.id)).into).toBe(branch);
			expect((await itemOf(second.row.id)).into).toBe(branch);
			await expect(mq.enqueue(wsRow, [first.row.id], actor, { method: "squash", closeAfter: false, into: "staging", newProject: {} })).rejects.toThrow();
		} finally {
			t.deps.containers.create = create;
			await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.workspaceId, wsRow.id));
		}
	});

	test("reportSummary takes the Summary section only", () => {
		expect(reportSummary("# T\n\n## Summary\nOne.\nTwo.\n\n## Checks\n- ok")).toBe("One.\nTwo.");
		expect(reportSummary("# T\n\n## Summary\nLast section.")).toBe("Last section.");
		expect(reportSummary("# T\n\nNo summary")).toBeNull();
		expect(reportSummary(null)).toBeNull();
	});

	test("GitHub refusing to retarget fails the item at once with its reason, and the merge project hears of it", async () => {
		const { row, link } = await project();
		// The project made to merge into the branch: it works on it.
		const [target] = await t.deps.db.insert(container).values({ workspaceId: wsRow.id, slug: `merge${n}`, title: "Release 13", instructions: "x", status: "ready" }).returning();
		await t.deps.db.insert(containerRepo).values({ containerId: target!.id, repoId: repoRow.id, mode: "worktree", branch: "merge/release-13", base: "origin/main" });
		refuse.set(link.prNumber!, { message: "Validation failed", errors: [{ resource: "PullRequest", code: "custom", message: "There are no new commits between base branch 'merge/release-13' and head branch 'ctr/x'." }] });
		const said: { id: string; text: string }[] = [];
		const say = (mq as unknown as { say: (r: { id: string }, text: string) => Promise<void> }).say;
		(mq as unknown as { say: unknown }).say = async (r: { id: string }, text: string) => void said.push({ id: r.id, text });
		try {
			await mq.enqueue(wsRow, [row.id], actor, { method: "squash", closeAfter: false, into: "merge/release-13" });
			expect(await step(await itemOf(row.id))).toBe("next");
			const item = await itemOf(row.id);
			expect(item.state).toBe("failed");
			expect(item.error).toContain("There are no new commits between base branch");
			expect(item.error).toContain("already on merge/release-13");
			// The pull request and the worktree stay on their own base.
			expect((await t.deps.db.select().from(containerRepo).where(eq(containerRepo.id, link.id)))[0]!.base).toBe("origin/main");
			expect(said.some((s) => s.id === target!.id && s.text.includes(`“${row.title}” could not be merged into merge/release-13`))).toBe(true);
		} finally {
			(mq as unknown as { say: unknown }).say = say;
			refuse.clear();
			await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.workspaceId, wsRow.id));
		}
	});

	test("a pull request already on the branch is not retargeted again", async () => {
		const { row, link } = await project("origin/staging");
		bases.set(link.prNumber!, "staging");
		await mq.enqueue(wsRow, [row.id], actor, { method: "squash", closeAfter: false, into: "staging" });
		calls.length = 0;
		await step(await itemOf(row.id));
		expect(calls.some((c) => c.call.startsWith("PATCH") || c.call.includes("/git/"))).toBe(false);
	});
});
