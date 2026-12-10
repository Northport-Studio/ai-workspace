import { expect, test } from "bun:test";
import { canvasSheet, orgMember, workspace } from "../db/schema/index.ts";
import { createTestApp } from "../testing/harness.ts";
import { docsPlace, otherTabs } from "./sheets.ts";

test("a place's docs are the workspace's own, or a document of docs kept apart it names; pins are read from documents of docs only", async () => {
	const t = await createTestApp();
	const owner = await t.signUp("owner@northport.dev");
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [created] = await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "asset-library", name: "Asset library", status: "ready", createdBy: owner.id }).returning();
	const ws = created!;
	const [flow] = await t.deps.db.insert(canvasSheet).values({ workspaceId: ws.id, name: "Checkout flow", kind: "canvas", createdBy: owner.id }).returning();
	const [hiring] = await t.deps.db.insert(canvasSheet).values({ workspaceId: ws.id, name: "Hiring", kind: "tab", createdBy: owner.id }).returning();

	expect(await docsPlace(t.deps.db, owner.id, ws.id, null)).toMatchObject({ sheetId: null, prefix: "" });
	// An extra canvas from before (the feature is gone) keeps no docs: its place's docs are the workspace's.
	expect(await docsPlace(t.deps.db, owner.id, ws.id, flow!.id)).toMatchObject({ sheetId: null });
	expect(await docsPlace(t.deps.db, owner.id, ws.id, hiring!.id)).toMatchObject({ sheetId: hiring!.id, prefix: `sheets/${hiring!.id}/` });

	// Pins come from the documents of docs, never from an old extra canvas.
	const home = (await docsPlace(t.deps.db, owner.id, ws.id, null))!;
	expect((await otherTabs(t.deps.db, owner.id, ws.id, home.docId)).map((tab) => tab.sheetId)).toEqual([hiring!.id]);

	// Every member of the workspace opens it.
	const member = await t.signUp("member@northport.dev");
	await t.deps.db.insert(orgMember).values({ orgId: org.id, userId: member.id, role: "member" });
	expect((await otherTabs(t.deps.db, member.id, ws.id, home.docId)).map((tab) => tab.sheetId)).toEqual([hiring!.id]);
	expect(await docsPlace(t.deps.db, member.id, ws.id, hiring!.id)).toMatchObject({ sheetId: hiring!.id });

	// Someone outside the workspace has no place.
	const stranger = await t.signUp("stranger@example.com");
	expect(await docsPlace(t.deps.db, stranger.id, ws.id, hiring!.id)).toBeNull();
	await t.close();
});
