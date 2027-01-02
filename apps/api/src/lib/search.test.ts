import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds } from "@yard/shared/canvas";
import type { SearchResults } from "@yard/shared/contract";
import { type FakeRunner, fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { registerDocLinkWriter, docTextListeners } from "./doc-links.ts";
import { backfillSearch } from "./search-index.ts";
import { indexEntry, plainOfReferences, snippetOf, tsQueryOf } from "./search.ts";

describe("search", () => {
	let t: TestApp;
	let alex: TestUser;
	let sam: TestUser;
	let wsId: string;
	let runnerId: string;
	let docOf: FakeRunner["docOf"];

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		sam = await t.signUp("sam@northport.dev", "Sam Lee");
		const orgId = await t.createOrg(alex, "Northport");
		runnerId = await t.addRunner(orgId);
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
		({ docOf } = fakeRunner(t, runnerId, (method) => (method === "git.files" ? { files: ["uploads/menu-photo.png", "uploads/notes/pricing.csv", "README.md"] } : {})));
	});
	afterAll(() => t.close());

	const find = async (who: TestUser, q: string, kinds?: string) => (await (await who.get(`/v1/workspaces/${wsId}/entities/search?q=${encodeURIComponent(q)}${kinds ? `&kinds=${kinds}` : ""}`)).json()) as SearchResults;

	test("words become a prefix query, and the snippet marks the match", () => {
		expect(tsQueryOf("Check out!")).toBe("check:* & out:*");
		expect(tsQueryOf("  ")).toBeNull();
		expect(snippetOf("We ship the checkout page on Friday", "checkout")).toBe("We ship the «checkout» page on Friday");
	});

	test("references are indexed as their labels, not their markup", () => {
		expect(plainOfReferences("See [[task:tsk_1]](T-42) and [[calendar-entry:cal_9]](Standup) on [[date:2026-12-16]](Tue 16 Dec)")).toBe("See T-42 and Standup on Tue 16 Dec");
		expect(plainOfReferences("Bare [[doc:abc]] stays out")).toBe("Bare  stays out");
		expect(plainOfReferences("A [normal](https://x.dev) link")).toBe("A [normal](https://x.dev) link");
	});

	test("the backfill indexes an existing workspace's docs and uploads, and a search finds them by their words", async () => {
		const ydoc = docOf(docIds.workspace(wsId));
		const meta = addDoc(ydoc, { title: "Launch brief" });
		const counts = await backfillSearch(t.deps, wsId);
		expect(counts.docs).toBe(1);
		expect(counts.files).toBe(2);
		expect((await find(alex, "launch")).results.map((r) => r.ref)).toEqual([`doc:${meta.id}`]);
		expect((await find(alex, "pricing")).results.map((r) => r.ref)).toEqual(["file:uploads/notes/pricing.csv"]);
		expect((await find(alex, "menu", "file")).results).toHaveLength(1);
		expect((await find(alex, "menu", "doc")).results).toHaveLength(0);
	});

	test("a doc's text is findable once its writing pauses", async () => {
		const writer = registerDocLinkWriter(t.deps, docTextListeners);
		const ydoc = docOf(docIds.workspace(wsId));
		addDoc(ydoc, { title: "Roadmap" });
		await writer.flush(docIds.workspace(wsId), runnerId);
		expect((await find(alex, "roadmap")).results.map((r) => r.title)).toEqual(["Roadmap"]);
	});

	test("comments are found, and a private thing only by its people", async () => {
		await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "entity", ref: "task:tsk_one", label: "One" }, body: "The zebra crossing needs a sign" });
		expect((await find(alex, "zebra")).results.map((r) => r.kind)).toEqual(["comment"]);
		await indexEntry(t.deps.db, { workspaceId: wsId, key: "conversation-message:cvm_0", kind: "conversation-message", title: "Message", body: "dentist appointment", visibleTo: [alex.id] });
		expect((await find(alex, "dentist")).results).toHaveLength(1);
		// An entry of the removed calendar is still indexed, and never found.
		await indexEntry(t.deps.db, { workspaceId: wsId, key: "calendar-entry:cal_1", kind: "calendar-entry", title: "Dentist appointment", visibleTo: [alex.id] });
		await indexEntry(t.deps.db, { workspaceId: wsId, key: "conversation-message:cvm_1", kind: "conversation-message", title: "Message", body: "dentist on Tuesday?", visibleTo: [sam.id] });
		expect((await find(alex, "dentist")).results.map((r) => r.ref)).toEqual(["conversation-message:cvm_0"]);
		// Sam is not a member: 404. Even as one, the private entry would be left out (visible_to).
		expect((await sam.get(`/v1/workspaces/${wsId}/entities/search?q=dentist`)).status).toBe(404);
	});
});
