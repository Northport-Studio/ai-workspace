/**
 * `yard task list|show|update|comment` (`box.call` ops `task.*`): a project's box sees the tasks started from the
 * project or linked to it, the workspace's box every task; a viewer reads but changes nothing; a comment from a turn
 * is the agent's, in the task's one comment thread.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp } from "@yard/shared/protocol";
import { container, runner, task, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
const ids: Record<string, string> = {};

type Answer = { ok: true; data: Record<string, any> } | { ok: false; code: string; error: string };
function call(request: Record<string, unknown>, opts: { who?: TestUser; container?: string | null; kind?: "turn" | "terminal" } = {}): Promise<Answer> {
	const who = opts.who ?? alex;
	const project = opts.container === undefined ? "menu" : opts.container;
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: project, kind: opts.kind ?? "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: project, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.53.0" }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	for (const slug of ["menu", "kitchen"]) {
		const [row] = await db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, createdBy: alex.id, status: "ready" }).returning();
		ids[slug] = row!.id;
	}
	links.isOnline = () => true;
	links.version = () => "0.53.0";
	cli = new BoxCli(t.deps);
	// T-1 started from menu, T-2 links to menu in its notes, T-3 belongs to kitchen, T-4 is nobody's (done).
	for (const [title, body] of [["Menu page", ""], ["Prices", `For [[project:${ids.menu}]](menu)`], ["Kitchen board", ""], ["Old", ""]] as const) {
		const made = (await (await alex.post(`/v1/workspaces/${wsId}/tasks`, { title, body })).json()) as { id: string };
		ids[title] = made.id;
	}
	await alex.patch(`/v1/tasks/${ids["Menu page"]}`, { containerId: ids.menu });
	await alex.patch(`/v1/tasks/${ids["Kitchen board"]}`, { containerId: ids.kitchen });
	await alex.patch(`/v1/tasks/${ids.Old}`, { status: "done" });
});
afterAll(() => t.close());

describe("yard task in a box", () => {
	test("a project's box lists its own tasks; the workspace's box all open ones", async () => {
		const mine = await call({ op: "task.list" });
		expect(mine.ok && mine.data.tasks.map((x: { ref: string }) => x.ref)).toEqual(["T-1", "T-2"]);
		const all = await call({ op: "task.list", all: true }, { container: null });
		expect(all.ok && all.data.tasks.map((x: { ref: string }) => x.ref)).toEqual(["T-1", "T-2", "T-3", "T-4"]);
		const open = await call({ op: "task.list" }, { container: null });
		expect(open.ok && open.data.tasks.map((x: { ref: string }) => x.ref)).toEqual(["T-1", "T-2", "T-3"]);
		// Another project's task is not this box's.
		const other = await call({ op: "task.show", task: "T-3" });
		expect(other.ok ? null : other.code).toBe("task_not_found");
	});

	test("update and comment: the task moves on and the comment shows; a viewer only reads", async () => {
		const moved = await call({ op: "task.update", task: "t-1", status: "review", note: "Ready for a look" });
		expect(moved.ok && moved.data).toMatchObject({ ref: "T-1", status: "review", comments: [{ author: "Alex Kim", text: "Ready for a look" }] });
		const again = await call({ op: "task.comment", task: "1", text: "Screenshots attached" });
		expect(again.ok && again.data.comments.map((c: { text: string }) => c.text)).toEqual(["Ready for a look", "Screenshots attached"]);
		const [row] = await t.deps.db.select({ status: task.status }).from(task).where((await import("drizzle-orm")).eq(task.id, ids["Menu page"]!));
		expect(row!.status).toBe("review");

		const viewer = await call({ op: "task.update", task: "T-1", status: "done" }, { who: hannah });
		expect(viewer.ok ? null : viewer.code).toBe("forbidden");
		expect((await call({ op: "task.show", task: "T-1" }, { who: hannah })).ok).toBe(true);
		expect(() => BoxCliOp.parse({ op: "task.show", task: "cth_1" })).toThrow();
	});
});
