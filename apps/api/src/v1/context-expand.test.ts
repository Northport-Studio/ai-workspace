/** What dropped things bring along: each thing they reference, with why it came. Another organization's workspace is not there. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { addDoc, docIds, pageFragment } from "@yard/shared/canvas";
import type { ContextExpandResult } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let outsider: TestUser;
let wsId: string;
let outer: string;
let inner: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	outsider = await t.signUp("outsider@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.43.0" }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const docs = new Map<string, Y.Doc>();
	const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
	const home = docOf(docIds.workspace(wsId));
	inner = addDoc(home, { title: "Editors compared" }).id;
	outer = addDoc(home, { title: "Launch plan" }).id;
	applyMarkdownToFragment(pageFragment(home, outer), `See [[doc:${inner}]](Editors compared).\n`, "test");
	links.isOnline = () => true;
	rooms.read = (async (docId: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(docOf(docId))) as never;
}, 60_000);
afterAll(() => t.close());

test("a doc brings the doc it links, with why", async () => {
	const res = await alex.post(`/v1/workspaces/${wsId}/context/expand`, { entities: [{ kind: "doc", id: outer }] });
	expect(res.status).toBe(200);
	const plan = (await res.json()) as ContextExpandResult;
	expect(plan.items.map((i) => [i.title, i.depth, i.why])).toEqual([
		["Launch plan", 0, "You added it"],
		["Editors compared", 1, "Linked from “Launch plan”"],
	]);
	expect(plan.items[1]!.via).toBe(plan.items[0]!.key);
	expect(plan.leftOut).toEqual([]);
});

test("another organization's workspace is not found", async () => {
	expect((await outsider.post(`/v1/workspaces/${wsId}/context/expand`, { entities: [{ kind: "doc", id: outer }] })).status).toBe(404);
});
