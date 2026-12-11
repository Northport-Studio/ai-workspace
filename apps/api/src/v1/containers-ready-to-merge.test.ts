import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * Ready to merge: someone is happy with a Done project, so it leaves the active lists for the Ready to merge list,
 * and back again with false. Work that is not finished cannot be marked.
 */
let t: TestApp;
let wsId: string;
let owner: Awaited<ReturnType<TestApp["signUp"]>>;
let n = 0;

async function project(values: Partial<typeof container.$inferInsert>) {
	const slug = `r${++n}`;
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "done", agentState: "idle", createdBy: owner.id, ...values }).returning();
	return row!;
}
const readCtr = async (id: string) => (await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("ready@northport.dev", "Owner");
	wsId = await t.addWorkspace(await t.createOrg(owner, "Northport"), owner, { slug: "studio", name: "Studio" });
}, 60_000);
afterAll(() => t.close());

describe("PATCH /containers/{id} readyToMerge", () => {
	test("marks a Done project ready to merge, and puts it back", async () => {
		const row = await project({});
		const res = await owner.patch(`/v1/containers/${row.id}`, { readyToMerge: true });
		expect(res.status).toBe(200);
		const marked = (await res.json()) as { readyToMergeAt: string | null };
		expect(marked.readyToMergeAt).toBeString();
		expect((await readCtr(row.id)).readyToMergeAt).toBeInstanceOf(Date);

		// Marking again keeps the first time.
		const again = (await (await owner.patch(`/v1/containers/${row.id}`, { readyToMerge: true })).json()) as { readyToMergeAt: string | null };
		expect(again.readyToMergeAt).toBe(marked.readyToMergeAt);

		const back = await owner.patch(`/v1/containers/${row.id}`, { readyToMerge: false });
		expect(back.status).toBe(200);
		expect(((await back.json()) as { readyToMergeAt: string | null }).readyToMergeAt).toBeNull();
	});

	test("refuses a project still being worked on, or whose agent asks something", async () => {
		for (const values of [{ status: "ready" as const, agentState: "running" as const }, { status: "draft" as const }, { agentState: "awaiting_input" as const }]) {
			const row = await project(values);
			const res = await owner.patch(`/v1/containers/${row.id}`, { readyToMerge: true });
			expect(res.status).toBe(409);
			expect((await readCtr(row.id)).readyToMergeAt).toBeNull();
		}
	});

	test("a project listed carries the mark", async () => {
		const row = await project({ readyToMergeAt: new Date() });
		const res = await owner.get(`/v1/workspaces/${wsId}/containers`);
		const { containers } = (await res.json()) as { containers: { id: string; readyToMergeAt: string | null }[] };
		expect(containers.find((c) => c.id === row.id)?.readyToMergeAt).toBeString();
	});
});
