/**
 * Skipping one acceptance criterion (`POST /v1/containers/:id/criteria/skip|restore`): a skipped criterion leaves the
 * open ones, is listed with who skipped it and why, and no longer counts as open; restoring it opens it again. Only
 * an open criterion of the spec can be skipped. The runner is away, so the stored criteria are what is read.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { container, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let projectId: string;

type Criteria = { done: number; total: number; open: { text: string }[]; skipped: { text: string; reason: string | null; by: { name: string } | null }[] };

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	const [ctr] = await t.deps.db
		.insert(container)
		.values({ workspaceId: ws!.id, slug: "bulk", title: "Bulk select", instructions: "Bulk select", status: "done", createdBy: alex.id, criteriaDone: 1, criteriaTotal: 3, criteriaOpen: [{ text: "Long-press selects", reason: null, blocked: null }, { text: "Undo works", reason: "not wired", blocked: null }] })
		.returning();
	projectId = ctr!.id;
	t.deps.links.isOnline = () => false;
});
afterAll(() => t.close());

describe("skipping one criterion", () => {
	test("leaves the open ones, says who and why, and can be restored", async () => {
		const skipped = await alex.post(`/v1/containers/${projectId}/criteria/skip`, { text: "Long-press selects", reason: "touch comes later" });
		expect(skipped.status).toBe(200);
		const after = ((await skipped.json()) as { criteria: Criteria }).criteria;
		expect(after.done).toBe(1);
		expect(after.open.map((c) => c.text)).toEqual(["Undo works"]);
		expect(after.skipped).toMatchObject([{ text: "Long-press selects", reason: "touch comes later", by: { name: "Alex Kim" } }]);

		// Skipping it again changes nothing; a criterion that is not open cannot be skipped.
		expect((await alex.post(`/v1/containers/${projectId}/criteria/skip`, { text: "Long-press selects" })).status).toBe(200);
		expect((await alex.post(`/v1/containers/${projectId}/criteria/skip`, { text: "Not in the spec" })).status).toBe(404);

		const restored = await alex.post(`/v1/containers/${projectId}/criteria/restore`, { text: "Long-press selects" });
		expect(restored.status).toBe(200);
		const back = ((await restored.json()) as { criteria: Criteria }).criteria;
		expect(back.skipped).toEqual([]);
		expect(back.open.map((c) => c.text).sort()).toEqual(["Long-press selects", "Undo works"]);
	});

	test("a done project with only skipped criteria left is not held for open criteria", async () => {
		await alex.post(`/v1/containers/${projectId}/criteria/skip`, { text: "Long-press selects" });
		const res = await alex.post(`/v1/containers/${projectId}/criteria/skip`, { text: "Undo works" });
		const dto = (await res.json()) as { criteria: Criteria; statusLabel?: string };
		expect(dto.criteria.open).toEqual([]);
		expect(dto.criteria.skipped).toHaveLength(2);
		expect(dto.criteria.total - dto.criteria.done - dto.criteria.skipped.length).toBe(0);
	});
});
