import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * Deleting a project answers at once: the project is marked deleting (off-limits, shown as such) and the runner
 * removes its box, worktrees and files in the background, however long that takes. A delete cut short is finished
 * by a later sweep.
 */
let t: TestApp;
let owner: Awaited<ReturnType<TestApp["signUp"]>>;
let orgId: string;
let runnerId: string;
let wsId: string;
/** The runner's `container.remove` calls, each waiting until the test lets it finish. */
const pending: { slug: string; finish: () => void }[] = [];
let failRemove = false;

async function project(slug: string) {
	return (await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "ready", createdBy: owner.id }).returning())[0]!;
}
const rowOf = async (id: string) => (await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("deleting@northport.dev", "Owner");
	orgId = await t.createOrg(owner, "Northport");
	runnerId = await t.addRunner(orgId);
	wsId = (await t.deps.db.insert(workspace).values({ orgId, slug: "main", name: "Main", status: "ready", runnerId, createdBy: owner.id }).returning())[0]!.id;
	t.deps.links.isOnline = (id: string) => id === runnerId;
	t.deps.links.call = (async (_runner: string, method: string, params: { slug?: string }) => {
		if (method !== "container.remove") return {};
		if (failRemove) throw new Error("runner went away");
		await new Promise<void>((finish) => pending.push({ slug: params.slug ?? "", finish }));
		return { ok: true };
	}) as typeof t.deps.links.call;
}, 60_000);
afterAll(() => t.close());

describe("deleting a project", () => {
	test("answers before the runner is done; the project is deleting until its files are gone", async () => {
		const p = await project("slow");
		const kid = await project("kid");
		await t.deps.db.update(container).set({ parentId: p.id }).where(eq(container.id, kid.id));

		expect((await owner.delete(`/v1/containers/${p.id}?force=true`)).status).toBe(200);
		const during = await rowOf(p.id);
		expect(during.deletingAt).not.toBeNull();
		expect(during.deletedAt).toBeNull();
		// Its sub-project moves up at once.
		expect((await rowOf(kid.id)).parentId).toBeNull();
		// It is listed as deleting, and refuses changes meanwhile; asking to delete it again is fine.
		const listed = (await (await owner.get(`/v1/workspaces/${wsId}/containers`)).json()) as { containers: { id: string; deletingAt: string | null }[] };
		expect(listed.containers.find((c) => c.id === p.id)?.deletingAt).toBe(during.deletingAt!.toISOString());
		expect((await owner.post(`/v1/containers/${p.id}/close?force=true`)).status).toBe(409);
		expect((await owner.delete(`/v1/containers/${p.id}?force=true`)).status).toBe(200);

		// The runner removes it in the background; then it is deleted.
		await waitFor(() => pending.some((call) => call.slug === "slow"));
		pending.find((call) => call.slug === "slow")!.finish();
		await t.deps.containers.removed(p.id);
		expect((await rowOf(p.id)).deletedAt).not.toBeNull();
	});

	test("a delete cut short is finished by the sweep once it is stale", async () => {
		const p = await project("stuck");
		failRemove = true;
		expect((await owner.delete(`/v1/containers/${p.id}?force=true`)).status).toBe(200);
		await t.deps.containers.removed(p.id);
		// The runner call failing does not keep the row: the delete goes on (its files are in the runner's trash later).
		expect((await rowOf(p.id)).deletedAt).not.toBeNull();

		// A row left deleting (the API restarted mid-way) is picked up by the sweep, not before it is stale.
		failRemove = false;
		const left = await project("left");
		await t.deps.db.update(container).set({ deletingAt: new Date() }).where(eq(container.id, left.id));
		expect(await t.deps.containers.sweepDeleting()).toBe(0);
		const sweep = t.deps.containers.sweepDeleting(new Date(Date.now() + 11 * 60_000));
		await waitFor(() => pending.some((call) => call.slug === "left"));
		pending.find((call) => call.slug === "left")!.finish();
		expect(await sweep).toBe(1);
		expect((await rowOf(left.id)).deletedAt).not.toBeNull();
	});
});

async function waitFor(ok: () => boolean, ms = 5_000): Promise<void> {
	const until = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > until) throw new Error("timed out");
		await Bun.sleep(10);
	}
}
