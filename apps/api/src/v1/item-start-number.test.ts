/** Starting work on an item makes its container and nothing else: no second item, so no number is skipped. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { item } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let projectId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	projectId = await t.addWorkspace(orgId, alex, { runnerId });
	fakeRunner(t, runnerId, (method) => (method === "doc.load" ? { state: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString("base64") } : { repos: [], worktrees: [] }));
	// The agent's choice is not what this is about.
	t.deps.agents.resolve = (async () => ({})) as never;
}, 60_000);
afterAll(() => t.close());

const make = async (title: string) => (await (await alex.post(`/v1/projects/${projectId}/items`, { title })).json()) as Item;

test("an item that starts keeps its number, and the next one gets the next number", async () => {
	const first = await make("Pricing page");
	const res = await alex.post(`/v1/items/${first.id}/start`, { planFirst: false });
	expect(res.status).toBe(200);
	const { containerId } = (await res.json()) as { containerId: string };
	const rows = await t.deps.db.select().from(item).where(eq(item.projectId, projectId));
	expect(rows.map((r) => [r.id, r.containerId, r.title])).toEqual([[first.id, containerId, "Pricing page"]]);
	expect((await make("Billing export")).number).toBe(first.number + 1);
}, 30_000);
