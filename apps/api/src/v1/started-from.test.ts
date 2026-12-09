/**
 * A project started from a selection in a doc: it links to the doc (`started_from`) with the selected passage, and the
 * doc lists it among what links to it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds } from "@yard/shared/canvas";
import type { LinksDto } from "@yard/shared/contract";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let docId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	docId = addDoc(fakeRunner(t, runnerId).docOf(docIds.workspace(wsId)), { title: "Pricing" }).id;
}, 60_000);
afterAll(() => t.close());

describe("start a project from a selection", () => {
	test("the project links to the doc with the passage, both ways", async () => {
		const quote = "Annual plans get two months free.";
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Annual plans", instructions: quote, start: false, docId, fromQuote: quote });
		expect(res.status).toBe(200);
		const made = await json<{ id: string }>(res);
		const out = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=project:${made.id}`));
		const link = out.outgoing.find((l) => l.relation === "started_from");
		expect(link).toMatchObject({ to: { key: `doc:${docId}` }, quote });
		const back = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=doc:${docId}`));
		expect(back.incoming.map((l) => [l.from.key, l.relation])).toContainEqual([`project:${made.id}`, "started_from"]);
	});

	test("a doc that is not in the workspace is refused", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Nope", instructions: "x", start: false, docId: "doc_missing", fromQuote: "x" });
		expect(res.status).toBe(404);
	});
});
