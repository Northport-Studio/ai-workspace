import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { canvasBoard, canvasSheet, canvasSheetMember, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";
import { resolveMirrors } from "./sheets.ts";
import { sheetAccess, sheetRoleFor, visibleSheets } from "./workspace-scope.ts";

let t: TestApp;
const people = {} as Record<"owner" | "admin" | "editor" | "viewer" | "listed" | "outsider", TestUser>;
let wsId: string;
let open: string;
let restricted: string;
let alsoRestricted: string;
let sameBoardOpen: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	people.owner = await t.signUp("owner@northport.dev", "Owner");
	const org = (await (await people.owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const join = async (email: string, role: "admin" | "member") => {
		const created = (await (await people.owner.post(`/v1/orgs/${org.id}/invites`, { email, role })).json()) as { url: string };
		const person = await t.signUp(email);
		await person.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		return person;
	};
	people.admin = await join("admin@northport.dev", "admin");
	people.editor = await join("editor@northport.dev", "member");
	people.viewer = await join("viewer@northport.dev", "member");
	people.listed = await join("listed@northport.dev", "member");
	people.outsider = await t.signUp("outsider@elsewhere.dev");
	const [ws] = await db.insert(workspace).values({ orgId: org.id, slug: "asset-library", name: "Asset library", status: "ready", createdBy: people.owner.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values([
		{ workspaceId: wsId, userId: people.viewer.id, role: "viewer" },
		{ workspaceId: wsId, userId: people.listed.id, role: "viewer" },
	]);
	const [creative, leadership] = await db
		.insert(canvasBoard)
		.values([
			{ workspaceId: wsId, name: "Creative", position: 1, createdBy: people.editor.id },
			{ workspaceId: wsId, name: "Leadership", position: 2, createdBy: people.editor.id },
		])
		.returning();
	open = (await db.insert(canvasSheet).values({ workspaceId: wsId, boardId: creative!.id, name: "Creative", createdBy: people.editor.id }).returning())[0]!.id;
	// Two restricted tabs, each with its own list; a third on the same board stays open to the workspace.
	restricted = (await db.insert(canvasSheet).values({ workspaceId: wsId, boardId: leadership!.id, name: "Plans", position: 1, access: "restricted", createdBy: people.editor.id }).returning())[0]!.id;
	alsoRestricted = (await db.insert(canvasSheet).values({ workspaceId: wsId, boardId: leadership!.id, name: "Numbers", position: 2, access: "restricted", createdBy: people.owner.id }).returning())[0]!.id;
	sameBoardOpen = (await db.insert(canvasSheet).values({ workspaceId: wsId, boardId: leadership!.id, name: "Notes", position: 3, createdBy: people.owner.id }).returning())[0]!.id;
	await db.insert(canvasSheetMember).values([
		// Whoever restricts a sheet is put on its list.
		{ sheetId: restricted, userId: people.editor.id, role: "editor" },
		{ sheetId: alsoRestricted, userId: people.editor.id, role: "editor" },
		// On the list as an editor, but only a viewer of the workspace.
		{ sheetId: restricted, userId: people.listed.id, role: "editor" },
		{ sheetId: alsoRestricted, userId: people.listed.id, role: "editor" },
	]);
});
afterAll(() => t.close());

const standing = async (who: keyof typeof people, sheet: string) => {
	const access = await sheetAccess(t.deps.db, people[who].id, sheet);
	return access ? { role: access.sheetRole, canManage: access.canManage } : null;
};

describe("sheetAccess", () => {
	test("a tab of a board open to the workspace is what the workspace is to each person", async () => {
		expect(await standing("owner", open)).toEqual({ role: "owner", canManage: true });
		expect(await standing("admin", open)).toEqual({ role: "owner", canManage: true });
		// Its creator manages it; another editor works on it.
		expect(await standing("editor", open)).toEqual({ role: "editor", canManage: true });
		expect(await standing("viewer", open)).toEqual({ role: "viewer", canManage: false });
		expect(await standing("outsider", open)).toBeNull();
	});

	test("a restricted tab: owners and org admins always, others only from its own list, at the lower of the two roles", async () => {
		expect(await standing("owner", restricted)).toEqual({ role: "owner", canManage: true });
		expect(await standing("admin", restricted)).toEqual({ role: "owner", canManage: true });
		// Not on the list.
		expect(await standing("viewer", restricted)).toBeNull();
		expect(await standing("outsider", restricted)).toBeNull();
		// An editor of the board who only views the workspace views its tabs.
		expect(await standing("listed", restricted)).toEqual({ role: "viewer", canManage: false });
		// On the list: the tab they made is theirs to delete, another person's is not.
		expect(await standing("editor", restricted)).toEqual({ role: "editor", canManage: true });
		expect(await standing("editor", alsoRestricted)).toEqual({ role: "editor", canManage: false });
		// Its own list, whoever made it; a tab of the same board that is not restricted stays open.
		expect(await standing("viewer", alsoRestricted)).toBeNull();
		expect(await standing("viewer", sameBoardOpen)).toEqual({ role: "viewer", canManage: false });
		expect(await standing("listed", alsoRestricted)).toEqual({ role: "viewer", canManage: false });
		const seen = async (who: keyof typeof people, role: "editor" | "viewer") => (await visibleSheets(t.deps.db, people[who].id, { workspaceId: wsId, role })).map((s) => s.sheet.id);
		expect(await seen("viewer", "viewer")).toEqual([open, sameBoardOpen]);
		expect(await seen("listed", "viewer")).toEqual([open, restricted, alsoRestricted, sameBoardOpen]);
		expect(await sheetAccess(t.deps.db, people.owner.id, "sht_0000000000000000000000000z")).toBeNull();
	});

	test("the rule itself, for a sheet viewer who edits the workspace", () => {
		expect(sheetRoleFor({ role: "editor", userId: "u" }, { access: "restricted", createdBy: null }, "viewer")).toEqual({ role: "viewer", canManage: false });
		expect(sheetRoleFor({ role: "editor", userId: "u" }, { access: "restricted", createdBy: null }, null)).toBeNull();
		// Having made a restricted sheet is not being on its list.
		expect(sheetRoleFor({ role: "editor", userId: "u" }, { access: "restricted", createdBy: "u" }, null)).toBeNull();
		expect(sheetRoleFor({ role: "editor", userId: "u" }, { access: "restricted", createdBy: "u" }, "editor")).toEqual({ role: "editor", canManage: true });
		expect(sheetRoleFor({ role: "owner", userId: "u" }, { access: "restricted", createdBy: null }, null)).toEqual({ role: "owner", canManage: true });
	});

	test("a mirror of a tab the person may not open tells nothing; one of a sheet they may is read from there", async () => {
		const secretDoc = new Y.Doc();
		const secret = addBlock(secretDoc, { type: "note", x: 0, y: 0, title: "Secret plan" });
		applyMarkdownToFragment(secretDoc.getXmlFragment(noteFragmentName(secret.id)), "# Secret plan\n\nAcquire Atlas.\n", "t");
		const openDoc = new Y.Doc();
		const brief = addBlock(openDoc, { type: "note", x: 0, y: 0, title: "Brief" });
		applyMarkdownToFragment(openDoc.getXmlFragment(noteFragmentName(brief.id)), "# Brief\n", "t");
		const docs = new Map([
			[docIds.sheet(wsId, restricted), secretDoc],
			[docIds.sheet(wsId, open), openDoc],
		]);
		const rooms = { read: async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docs.get(docId)!) } as unknown as DocRooms;
		const mirrors = [
			{ id: "blk_m1", type: "mirror" as const, x: 0, y: 0, w: 280, source: { doc: docIds.sheet(wsId, restricted), block: secret.id } },
			{ id: "blk_m2", type: "mirror" as const, x: 0, y: 0, w: 280, source: { doc: docIds.sheet(wsId, open), block: brief.id } },
			// Another workspace's document is never read through a mirror.
			{ id: "blk_m3", type: "mirror" as const, x: 0, y: 0, w: 280, source: { doc: docIds.workspace("ws_other"), block: brief.id } },
		];
		const forViewer = await resolveMirrors(t.deps.db, rooms, "rnr", people.viewer.id, wsId, mirrors);
		expect([...forViewer.keys()]).toEqual(["blk_m2"]);
		expect(forViewer.get("blk_m2")).toMatchObject({ sheet: "Creative", prefix: `sheets/${open}/`, noteText: "# Brief\n" });
		const forOwner = await resolveMirrors(t.deps.db, rooms, "rnr", people.owner.id, wsId, mirrors);
		expect([...forOwner.keys()].sort()).toEqual(["blk_m1", "blk_m2"]);
		expect(forOwner.get("blk_m1")!.noteText).toContain("Acquire Atlas.");
	});
});
