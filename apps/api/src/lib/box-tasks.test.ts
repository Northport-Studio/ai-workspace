/**
 * `yard task list|show|update|comment` (`box.call` ops `task.*`): a project's box sees the tasks started from the
 * project or linked to it, the workspace's box every task; a viewer reads but changes nothing; a comment from a turn
 * is the agent's, in the task's one comment thread.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock } from "@yard/shared/canvas";
import { resolveContext } from "@yard/shared/entity";
import { BoxCliOp } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, entityLink, repo, task, workspaceAgent, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";
import { workspaceHost } from "./chat/context-host.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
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
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	for (const slug of ["menu", "kitchen"]) {
		const [row] = await db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, createdBy: alex.id, status: "ready" }).returning();
		ids[slug] = row!.id;
	}
	links.isOnline = () => true;
	links.version = () => "0.66.0";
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
		const [row] = await t.deps.db.select({ status: task.status }).from(task).where(eq(task.id, ids["Menu page"]!));
		expect(row!.status).toBe("review");

		const viewer = await call({ op: "task.update", task: "T-1", status: "done" }, { who: hannah });
		expect(viewer.ok ? null : viewer.code).toBe("forbidden");
		expect((await call({ op: "task.show", task: "T-1" }, { who: hannah })).ok).toBe(true);
		expect(() => BoxCliOp.parse({ op: "task.show", task: "cth_1" })).toThrow();
	});

	test("add: a new task, handed to an agent or a rule by name; a viewer cannot", async () => {
		const [agent] = await t.deps.db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Reviewer", position: 0 }).returning();
		const made = await call({ op: "task.add", title: "Fix the menu", agent: "reviewer", whenFree: true }, { container: null });
		expect(made.ok && made.data).toMatchObject({ title: "Fix the menu", status: "todo" });
		const [row] = await t.deps.db.select({ agent: task.agent }).from(task).where(eq(task.title, "Fix the menu"));
		expect(row!.agent).toEqual({ agentId: agent!.id, whenFree: true });
		const missing = await call({ op: "task.add", title: "Nope", rule: "Nobody" }, { container: null });
		expect(missing.ok ? null : missing.code).toBe("rule_not_found");
		const viewer = await call({ op: "task.add", title: "Nope" }, { who: hannah, container: null });
		expect(viewer.ok ? null : viewer.code).toBe("forbidden");
	});
});

describe("a task given to an agent", () => {
	test("is its text plus what is attached to it: an upload, a code excerpt, a repository file; not what it mentions", async () => {
		const { db, rooms } = t.deps;
		const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
		await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
		// The workspace's canvas, as the runner's room would answer it: one code excerpt.
		const doc = new Y.Doc();
		const excerpt = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: "r1", repoId: rp!.id, repo: "atlas", path: "src/menu.ts", from: 3, to: 9 } as never);
		rooms.read = (async (_docId: string, _runner: string, read: (d: Y.Doc) => unknown) => read(doc)) as never;

		const menuTask = `task:${ids["Menu page"]}`;
		for (const thing of ["file:uploads/sketch.png", `block:${excerpt.id}`, `file:${rp!.id}:src/prices.ts@${rp!.id}`]) expect((await alex.post(`/v1/workspaces/${wsId}/links`, { to: menuTask, thing })).status).toBe(200);
		// A doc the task only mentions, and one that mentions the task: neither is context.
		await db.insert(entityLink).values([
			{ workspaceId: wsId, fromKey: menuTask, fromKind: "task", toKey: "doc:doc_brief01", toKind: "doc", relation: "mentions", originKey: menuTask },
			{ workspaceId: wsId, fromKey: "doc:doc_other1", fromKind: "doc", toKey: menuTask, toKind: "task", relation: "mentions", originKey: "doc:doc_other1" },
		]);

		const shown = await call({ op: "task.show", task: "T-1" });
		expect(shown.ok && shown.data.attached).toEqual([
			{ kind: "File", title: "uploads/sketch.png", files: [{ path: "uploads/sketch.png" }] },
			{ kind: "Code excerpt", title: expect.any(String), files: [{ path: "src/menu.ts", repo: "atlas", lines: { from: 3, to: 9 } }, { path: `.yard/canvas/${excerpt.id}.json` }] },
			{ kind: "File", title: `${rp!.id}:src/prices.ts`, files: [{ path: "src/prices.ts", repo: "atlas" }] },
		]);

		// The same through the resolver a turn and a project use: the task's text is a file of its own.
		const host = workspaceHost(t.deps, { runnerId, userId: alex.id, workspaceId: wsId }, { home: null, docSheets: [null], repos: [{ repoId: rp!.id, slug: "atlas" }] });
		const plan = await resolveContext([{ kind: "task", id: ids["Menu page"]! }], host);
		expect(plan.generated).toEqual([{ path: ".yard/run/context/task/T-1.md", text: "# T-1 Menu page\n\nStatus: review\n" }]);
		expect(plan.files.some((f) => f.path.includes("doc_"))).toBe(false);
		expect(plan.items.map((i) => i.ref.kind)).toEqual(["task", "file", "block", "file"]);

		// A task with nothing attached is its text alone.
		const bare = await call({ op: "task.show", task: "T-2" });
		expect(bare.ok && bare.data.attached).toEqual([]);
		const barePlan = await resolveContext([{ kind: "task", id: ids.Prices! }], host);
		expect(barePlan.files.map((f) => f.path)).toEqual([".yard/run/context/task/T-2.md"]);
	});
});
