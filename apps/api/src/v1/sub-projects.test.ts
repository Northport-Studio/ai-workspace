/**
 * Sub-projects (`container.parent_id`): a project made under another (`parentId` on create, `POST
 * /v1/containers/{id}/children` in bulk), moved under one or back to the top level (`PATCH /v1/containers/{id}`), the
 * rules every way of setting a parent shares (same workspace, open parent, no cycle, at most three levels), and what
 * happens to children when their parent is closed or deleted.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chat, chatQueue, container } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let bea: TestUser;
let wsId: string;
let otherWsId: string;
const calls: string[] = [];

type Dto = { id: string; slug: string; title: string; parentId: string | null; childCount: { open: number; total: number }; unstarted: boolean; status: string; closedAt: string | null };
const json = async <T = Dto>(res: Response): Promise<T> => (await res.json()) as T;

async function project(title: string, values: Partial<typeof container.$inferInsert> = {}) {
	const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title, instructions: title, status: "draft", createdBy: alex.id, ...values }).returning();
	return row!;
}
const rowOf = async (id: string) => (await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	bea = await t.signUp("bea@elsewhere.dev", "Bea Ruiz");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	// Another organisation's workspace, which Alex cannot see.
	otherWsId = await t.addWorkspace(await t.createOrg(bea, "Elsewhere"), bea, { slug: "else", name: "Else", runnerId });
	fakeRunner(t, runnerId, (method) => {
		calls.push(method);
		return { ok: true };
	});
});
afterAll(() => t.close());

describe("a parent", () => {
	test("a project made with parentId is its sub-project, and the parent counts it", async () => {
		const parent = await project("Security review");
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "SSRF in the image proxy", instructions: "Allow-list the hosts.", start: false, parentId: parent.id });
		expect(res.status).toBe(200);
		const child = await json(res);
		expect(child.parentId).toBe(parent.id);
		expect((await json(await alex.get(`/v1/containers/${parent.id}`))).childCount).toEqual({ open: 1, total: 1 });
		const listed = await json<{ containers: Dto[] }>(await alex.get(`/v1/workspaces/${wsId}/containers?parentId=${parent.id}`));
		expect(listed.containers.map((c) => c.title)).toEqual(["SSRF in the image proxy"]);
		const children = await json<{ containers: Dto[] }>(await alex.get(`/v1/containers/${parent.id}/children`));
		expect(children.containers.map((c) => c.id)).toEqual([child.id]);
	});

	test("PATCH moves a project under another and back to the top level", async () => {
		const a = await project("Billing page");
		const b = await project("Billing copy");
		const moved = await alex.patch(`/v1/containers/${b.id}`, { parentId: a.id });
		expect(moved.status).toBe(200);
		expect((await json(moved)).parentId).toBe(a.id);
		const back = await json(await alex.patch(`/v1/containers/${b.id}`, { parentId: null }));
		expect(back.parentId).toBeNull();
	});

	test("a cycle, a closed parent and more than three levels are refused, and the row is unchanged", async () => {
		const top = await project("Level one");
		const mid = await project("Level two", { parentId: top.id });
		const low = await project("Level three", { parentId: mid.id });
		// Under itself, or under its own descendant.
		expect((await alex.patch(`/v1/containers/${top.id}`, { parentId: top.id })).status).toBe(409);
		const cycle = await alex.patch(`/v1/containers/${top.id}`, { parentId: low.id });
		expect(cycle.status).toBe(409);
		expect((await json<{ code: string }>(cycle)).code).toBe("parent_cycle");
		expect((await rowOf(top.id)).parentId).toBeNull();
		// A fourth level.
		const loose = await project("Level four");
		const deep = await alex.patch(`/v1/containers/${loose.id}`, { parentId: low.id });
		expect(deep.status).toBe(409);
		expect((await json<{ code: string }>(deep)).code).toBe("too_deep");
		expect((await rowOf(loose.id)).parentId).toBeNull();
		// A two-level subtree may not go under a level-two project either (it would reach four).
		const pair = await project("Pair top");
		await project("Pair child", { parentId: pair.id });
		expect((await alex.patch(`/v1/containers/${pair.id}`, { parentId: mid.id })).status).toBe(409);
		expect((await alex.patch(`/v1/containers/${pair.id}`, { parentId: top.id })).status).toBe(200);
		// A closed parent.
		const shut = await project("Shut", { closedAt: new Date() });
		const closed = await alex.patch(`/v1/containers/${loose.id}`, { parentId: shut.id });
		expect(closed.status).toBe(409);
		expect((await json<{ code: string }>(closed)).code).toBe("parent_closed");
		expect((await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Under a closed one", start: false, parentId: shut.id })).status).toBe(409);
	});

	test("another workspace's project is not a parent, and its sub-projects cannot be reached (404)", async () => {
		const [theirs] = await t.deps.db.insert(container).values({ workspaceId: otherWsId, slug: "theirs", title: "Theirs", instructions: "", status: "draft", createdBy: bea.id }).returning();
		const mine = await project("Mine");
		const res = await alex.patch(`/v1/containers/${mine.id}`, { parentId: theirs!.id });
		expect(res.status).toBe(404);
		expect((await rowOf(mine.id)).parentId).toBeNull();
		expect((await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Cross", start: false, parentId: theirs!.id })).status).toBe(404);
		expect((await alex.post(`/v1/containers/${theirs!.id}/children`, { items: [{ title: "Nope" }] })).status).toBe(404);
		expect((await alex.get(`/v1/containers/${theirs!.id}/children`)).status).toBe(404);
		// And Bea cannot hang her project under Alex's either.
		expect((await bea.patch(`/v1/containers/${theirs!.id}`, { parentId: mine.id })).status).toBe(404);
	});
});

describe("bulk sub-projects", () => {
	test("50 items make 50 unstarted children in one call, with no agent turn", async () => {
		const parent = await project("Audit");
		const items = Array.from({ length: 50 }, (_, i) => ({ title: `Finding ${i + 1}`, instructions: `Fix finding ${i + 1}.` }));
		const res = await alex.post(`/v1/containers/${parent.id}/children`, { items });
		expect(res.status).toBe(200);
		const made = (await json<{ containers: Dto[] }>(res)).containers;
		expect(made).toHaveLength(50);
		for (const c of made) {
			expect(c.parentId).toBe(parent.id);
			expect(c.unstarted).toBe(true);
		}
		expect((await json(await alex.get(`/v1/containers/${parent.id}`))).childCount).toEqual({ open: 50, total: 50 });
		// Nothing queued for any of their chats, and no turn started.
		const queued = await t.deps.db.select({ id: chatQueue.id }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).innerJoin(container, eq(container.id, chat.containerId)).where(eq(container.parentId, parent.id));
		expect(queued).toHaveLength(0);
		expect(calls.filter((m) => m === "agent.run" || m === "chat.turn")).toHaveLength(0);
		// 51 is too many for one call.
		expect((await alex.post(`/v1/containers/${parent.id}/children`, { items: [...items, { title: "One more" }] })).status).toBe(400);
	});
});

describe("leaving the tree", () => {
	test("deleting a parent moves its children up to its own parent; none is deleted", async () => {
		const grand = await project("Grand");
		const parent = await project("Middle", { parentId: grand.id });
		const kid = await project("Kid", { parentId: parent.id });
		const top = await project("Orphan top");
		const orphan = await project("Orphan kid", { parentId: top.id });
		expect((await alex.delete(`/v1/containers/${parent.id}?force=true`)).status).toBe(200);
		const after = await rowOf(kid.id);
		expect(after.parentId).toBe(grand.id);
		expect(after.deletedAt).toBeNull();
		expect(after.workspaceId).toBe(wsId);
		expect((await alex.delete(`/v1/containers/${top.id}?force=true`)).status).toBe(200);
		expect((await rowOf(orphan.id)).parentId).toBeNull();
	});

	test("closing a parent keeps its open children a level up, or closes them with children=close", async () => {
		const keep = await project("Keep parent", { status: "draft" });
		const kept = await project("Kept child", { parentId: keep.id });
		expect((await alex.post(`/v1/containers/${keep.id}/close?force=true`)).status).toBe(200);
		expect((await rowOf(kept.id)).parentId).toBeNull();
		expect((await rowOf(kept.id)).closedAt).toBeNull();

		const shut = await project("Close parent");
		const gone = await project("Closed child", { parentId: shut.id });
		expect((await alex.post(`/v1/containers/${shut.id}/close?force=true&children=close`)).status).toBe(200);
		expect((await rowOf(gone.id)).closedAt).not.toBeNull();
		expect((await rowOf(gone.id)).parentId).toBe(shut.id);
	});
});
