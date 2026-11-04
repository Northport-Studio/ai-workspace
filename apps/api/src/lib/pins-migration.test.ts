/**
 * Canvas context pins move into the sidebar Pinned lists of everyone who may open the tab they are on, once per
 * workspace, and their flag is cleared. Against a stand-in runner whose documents are kept in memory.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, getBlock, noteFragmentName } from "@yard/shared/canvas";
import type { NavPin, Preferences } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, runner, userPreference, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { canvasPinsOf, withPins } from "./pins-migration.ts";

const note = (doc: Y.Doc, title: string, extra: Record<string, unknown> = {}) => {
	const block = addBlock(doc, { type: "note", x: 0, y: 0, title: "Untitled", ...extra });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
	return block.id;
};

describe("what a document's pins become", () => {
	test("the pinned blocks people see, top to bottom, each called what its tab calls it", () => {
		const doc = new Y.Doc();
		const lower = note(doc, "House rules", { pinned: true, y: 300 });
		const upper = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", pinned: true }).id;
		note(doc, "Not pinned");
		note(doc, "Old rules", { pinned: true, archived: { at: "2026-10-05T10:00:00.000Z" } });
		expect(canvasPinsOf(doc)).toEqual([
			{ id: upper, label: "northport/atlas", blockType: "repo" },
			{ id: lower, label: "House rules", blockType: "note" },
		]);
	});

	test("added at the end of a list, once each, up to what the sidebar keeps", () => {
		const pin = (id: string): NavPin => ({ kind: "block", id, label: id, sheetId: null, blockType: "note" });
		const doc: NavPin = { kind: "doc", id: "doc_1", label: "Roadmap" };
		expect(withPins([doc, pin("a")], [pin("a"), pin("b")])).toEqual([doc, pin("a"), pin("b")]);
		const full = Array.from({ length: 199 }, (_, i) => pin(`p${i}`));
		expect(withPins(full, [pin("x"), pin("y")])).toHaveLength(200);
	});
});

describe("moving a workspace's pins", () => {
	let t: TestApp;
	let alex: TestUser;
	let vera: TestUser;
	let wsId: string;
	let restricted: string;
	const docs = new Map<string, Y.Doc>();
	const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
	const blk = { rules: "", loose: "", secret: "" };
	const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
	const pinsOf = async (who: TestUser) => (await json<{ preferences: Preferences }>(await who.get("/v1/auth/me/preferences"))).preferences.pins?.[wsId] ?? [];

	beforeAll(async () => {
		t = await createTestApp();
		const { db, links, rooms } = t.deps;
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
		const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vera@northport.dev", role: "member" }));
		vera = await t.signUp("vera@northport.dev", "Vera Viewer");
		await vera.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		const outsider = await t.signUp("otto@elsewhere.dev", "Otto");
		await outsider.post("/v1/orgs", { name: "Elsewhere" });

		const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.30.0" }).returning();
		const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		await db.insert(workspaceMember).values({ workspaceId: wsId, userId: vera.id, role: "viewer" });
		const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Secret plans", kind: "canvas", createdBy: alex.id }).returning();
		restricted = sheet!.id;

		blk.rules = note(docOf(docIds.workspace(wsId)), "House rules", { pinned: true });
		blk.loose = note(docOf(docIds.workspace(wsId)), "Loose note");
		blk.secret = note(docOf(docIds.sheet(wsId, restricted)), "Launch date", { pinned: true });
		// Alex pinned the house rules to the sidebar already.
		await db.insert(userPreference).values({ userId: alex.id, prefs: { pins: { [wsId]: [{ kind: "block", id: blk.rules, label: "House rules", sheetId: null, blockType: "note" }] } } });

		links.isOnline = () => true;
		links.call = (async () => ({ ok: true })) as never;
		rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
		rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => change(docOf(docId))) as never;
	}, 60_000);
	afterAll(() => t.close());

	test("each person gets the pins of the tabs they may open, the flags are cleared, and it runs once", async () => {
		expect((await alex.get(`/v1/workspaces/${wsId}/sheets`)).status).toBe(200);
		expect(await pinsOf(alex)).toEqual([
			{ kind: "block", id: blk.rules, label: "House rules", sheetId: null, blockType: "note" },
			{ kind: "block", id: blk.secret, label: "Launch date", sheetId: restricted, blockType: "note" },
		]);
		// Everything in a workspace is open to its members.
		expect(await pinsOf(vera)).toEqual([
			{ kind: "block", id: blk.rules, label: "House rules", sheetId: null, blockType: "note" },
			{ kind: "block", id: blk.secret, label: "Launch date", sheetId: restricted, blockType: "note" },
		]);
		expect(getBlock(docOf(docIds.workspace(wsId)), blk.rules)?.pinned).toBeFalsy();
		expect(getBlock(docOf(docIds.sheet(wsId, restricted)), blk.secret)?.pinned).toBeFalsy();
		const [row] = await t.deps.db.select({ at: workspace.canvasPinsMovedAt }).from(workspace).where(eq(workspace.id, wsId));
		expect(row!.at).not.toBeNull();

		// Unpinned from the sidebar, it stays off: a block flagged again since is not moved twice.
		expect((await vera.patch("/v1/auth/me/preferences", { pins: { [wsId]: [] } })).status).toBe(200);
		note(docOf(docIds.workspace(wsId)), "Late pin", { pinned: true });
		await vera.get(`/v1/workspaces/${wsId}/sheets`);
		expect(await pinsOf(vera)).toEqual([]);
	});
});
