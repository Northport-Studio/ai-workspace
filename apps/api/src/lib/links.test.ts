import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { LinksDto } from "@yard/shared/contract";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { linksGone, linksOf, registerLinkGuard, syncLinks } from "./links.ts";
import { indexEntry } from "./search.ts";

describe("links between things", () => {
	let t: TestApp;
	let alex: TestUser;
	let wsId: string;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.66.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
	});
	afterAll(() => t.close());

	const links = async (ref: string) => (await (await alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(ref)}`)).json()) as LinksDto;

	test("a comment's mention is a link from what it is on, and editing the mention away removes it", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "entity", ref: "task:tsk_one", label: "One" }, body: "See [[doc:doc_0123456789abcdefghjkmnpqrs]](Brief) and [[date:2026-12-10]](Dec 10)" });
		expect(res.status).toBe(200);
		const thread = (await res.json()) as { comments: { id: string }[] };
		const out = await links("task:tsk_one");
		expect(out.outgoing.map((l) => l.to.key).sort()).toEqual(["date:2026-12-10", "doc:doc_0123456789abcdefghjkmnpqrs"]);
		expect((await links("doc:doc_0123456789abcdefghjkmnpqrs")).incoming.map((l) => l.from.key)).toEqual(["task:tsk_one"]);
		// Threads on the task are listed by its key.
		const listed = (await (await alex.get(`/v1/workspaces/${wsId}/comments?ref=task:tsk_one`)).json()) as { threads: unknown[] };
		expect(listed.threads).toHaveLength(1);
		await alex.patch(`/v1/comments/${thread.comments[0]!.id}`, { body: "Only [[date:2026-12-10]](Dec 10) now" });
		expect((await links("task:tsk_one")).outgoing.map((l) => l.to.key)).toEqual(["date:2026-12-10"]);
		await alex.delete(`/v1/comments/${thread.comments[0]!.id}`);
		expect((await links("task:tsk_one")).outgoing).toEqual([]);
	});

	test("a project and a file take comments and attachments like any other thing", async () => {
		for (const ref of ["project:ctr_files", "file:uploads/notes.pdf"]) {
			const res = await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "entity", ref, label: "It" }, body: "Looks right" });
			expect(res.status).toBe(200);
			const listed = (await (await alex.get(`/v1/workspaces/${wsId}/comments?ref=${encodeURIComponent(ref)}`)).json()) as { threads: unknown[] };
			expect(listed.threads).toHaveLength(1);
			const attached = await alex.post(`/v1/workspaces/${wsId}/links`, { to: ref, thing: "task:tsk_three" });
			expect(attached.status).toBe(200);
			const link = (await attached.json()) as { id: string };
			expect((await links(ref)).attached.map((l) => (l.from.key === ref ? l.to.key : l.from.key))).toEqual(["task:tsk_three"]);
			expect((await alex.delete(`/v1/links/${link.id}`)).status).toBe(200);
		}
	});

	test("attach and detach; a link that was not attached cannot be detached", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/links`, { to: "task:tsk_two", thing: "file:uploads/brief.pdf" });
		expect(res.status).toBe(200);
		const link = (await res.json()) as { id: string };
		expect((await links("task:tsk_two")).attached.map((l) => l.from.key === "task:tsk_two" ? l.to.key : l.from.key)).toEqual(["file:uploads/brief.pdf"]);
		expect((await alex.delete(`/v1/links/${link.id}`)).status).toBe(200);
		expect((await links("task:tsk_two")).attached).toEqual([]);
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: "doc:doc_x", fromKey: "doc:doc_x", targets: [{ key: "task:tsk_two" }] });
		const mention = (await links("task:tsk_two")).incoming[0]!;
		expect((await alex.delete(`/v1/links/${mention.id}`)).status).toBe(409);
	});

	test("a private thing is left out of links and backlinks for who may not open it", async () => {
		registerLinkGuard(["calendar-entry"], async (_db, { keys }) => new Set(keys.filter((key) => key.endsWith("_mine"))));
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: "calendar-entry:cal_secret", fromKey: "calendar-entry:cal_secret", targets: [{ key: "doc:doc_shared" }] });
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: "calendar-entry:cal_mine", fromKey: "calendar-entry:cal_mine", targets: [{ key: "doc:doc_shared" }] });
		expect((await links("doc:doc_shared")).incoming.map((l) => l.from.key)).toEqual(["calendar-entry:cal_mine"]);
		expect((await links("calendar-entry:cal_secret")).outgoing).toEqual([]);
		expect((await linksOf(t.deps.db, wsId, alex.id, "calendar-entry:cal_mine")).outgoing).toHaveLength(1);
	});

	test("links come with the titles of their other ends, and a deleted thing leaves every link it was on", async () => {
		await indexEntry(t.deps.db, { workspaceId: wsId, key: "project:ctr_gone", kind: "project", title: "Checkout redesign" });
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: "doc:doc_plan", fromKey: "doc:doc_plan", targets: [{ key: "project:ctr_gone" }, { key: "task:tsk_untitled" }] });
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: "project:ctr_gone", fromKey: "project:ctr_gone", targets: [{ key: "doc:doc_spec" }] });
		const out = await links("doc:doc_plan");
		expect(out.titles).toEqual({ "project:ctr_gone": "Checkout redesign" });
		await linksGone(t.deps.db, wsId, "project:ctr_gone");
		expect((await links("doc:doc_plan")).outgoing.map((l) => l.to.key)).toEqual(["task:tsk_untitled"]);
		expect((await links("doc:doc_spec")).incoming).toEqual([]);
	});
});
