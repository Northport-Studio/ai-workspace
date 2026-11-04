import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, addDoc, connectBlocks, docIds, noteFragmentName, pageFragment, readBlocks, readDocs, readEdges } from "@yard/shared/canvas";
import type { NavPin } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";
import { canvasSheet, runner, userPreference, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { copyInto, repairPins, repointedPins } from "./docs-merge.ts";

/** What `mergeTab` reads from a document of docs before it copies it. */
function held(doc: Y.Doc) {
	const docs = readDocs(doc);
	return {
		keepsDocs: true,
		blocks: readBlocks(doc),
		notes: new Map(readBlocks(doc).filter((b) => b.type === "note").map((b) => [b.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))])),
		docs,
		pages: new Map(docs.map((d) => [d.id, fragmentToMarkdown(pageFragment(doc, d.id))])),
		edges: readEdges(doc),
	};
}

test("copying a document of docs into the workspace's keeps every id, comes after its own docs, and copies nothing twice", () => {
	const source = new Y.Doc();
	const note = addBlock(source, { type: "note", x: 0, y: 0, title: "Editors" });
	applyMarkdownToFragment(source.getXmlFragment(noteFragmentName(note.id)), "# Editors\n\nTiptap.\n", "t");
	const proto = addBlock(source, { type: "prototype", x: 300, y: 0, title: "Grid", request: { what: "Grid" } });
	connectBlocks(source, proto.id, note.id);
	const doc = addDoc(source, { title: "Editors compared" });
	applyMarkdownToFragment(pageFragment(source, doc.id), `Intro\n\n[[block:${note.id}]](Editors)\n`, "t");

	const target = new Y.Doc();
	const own = addDoc(target, { title: "Roadmap" });
	expect(copyInto(target, held(source))).toEqual({ docs: 1, blocks: 2 });
	expect(readDocs(target).map((d) => [d.id, d.title])).toEqual([
		[own.id, "Roadmap"],
		[doc.id, "Editors compared"],
	]);
	expect(fragmentToMarkdown(pageFragment(target, doc.id))).toContain(`[[block:${note.id}]](Editors)`);
	expect(fragmentToMarkdown(target.getXmlFragment(noteFragmentName(note.id)))).toContain("Tiptap.");
	expect(readEdges(target)).toHaveLength(1);

	// A merge that stopped half way and runs again: what is there stays as it is, edits made since included.
	applyMarkdownToFragment(pageFragment(target, doc.id), "Edited after the merge\n", "t");
	expect(copyInto(target, held(source))).toEqual({ docs: 0, blocks: 0 });
	expect(readDocs(target)).toHaveLength(2);
	expect(readBlocks(target)).toHaveLength(2);
	expect(fragmentToMarkdown(pageFragment(target, doc.id))).toBe("Edited after the merge\n");
});

test("pins a stale test picks name the workspace's document; others are kept as they are", () => {
	const doc: NavPin = { kind: "doc", id: "d1", label: "Doc", sheetId: "tab" };
	const other: NavPin = { kind: "block", id: "b1", label: "Note", sheetId: "kept" };
	const file: NavPin = { kind: "file", id: "a.png", path: "a.png", label: "a.png" };
	expect(repointedPins([doc, other, file], (pin) => pin.sheetId === "tab")).toEqual([{ ...doc, sheetId: null }, other, file]);
	expect(repointedPins([other, file], (pin) => pin.sheetId === "tab")).toBeNull();
});

describe("pins follow a merged board tab", () => {
	let t: TestApp;
	let alex: TestUser;
	let wsId: string;
	let otherWs: string;
	let tab: string;
	let gone: string;
	const docs = new Map<string, Y.Doc>();
	const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
	const ids = { doc: "", note: "", merged: "", lost: "" };
	const pinsOf = async (ws: string) => ((await t.deps.db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, alex.id)))[0]?.prefs.pins?.[ws] ?? []) as NavPin[];

	beforeAll(async () => {
		t = await createTestApp();
		const { db, links, rooms } = t.deps;
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.30.0" }).returning();
		// Pins already moved, so only the merge and the repair touch them.
		const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId: r!.id, createdBy: alex.id, canvasPinsMovedAt: new Date() }).returning();
		const [ws2] = await db.insert(workspace).values({ orgId, slug: "other", name: "Other", status: "ready", runnerId: r!.id, createdBy: alex.id, canvasPinsMovedAt: new Date() }).returning();
		wsId = ws!.id;
		otherWs = ws2!.id;
		const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Old board", kind: "tab", createdBy: alex.id }).returning();
		tab = sheet!.id;
		// A board tab merged before pins followed (its sheet row is gone), and what it held is in the workspace's document.
		gone = "sht_merged_before";
		const source = docOf(docIds.sheet(wsId, tab));
		ids.doc = addDoc(source, { title: "Roadmap" }).id;
		ids.note = addBlock(source, { type: "note", x: 0, y: 0, title: "Rules" }).id;
		ids.merged = addBlock(docOf(docIds.workspace(wsId)), { type: "note", x: 0, y: 200, title: "Merged before" }).id;
		ids.lost = "blk_deleted";
		addDoc(docOf(docIds.workspace(wsId)), { title: "Workspace doc" });
		await db.insert(userPreference).values({
			userId: alex.id,
			prefs: {
				pins: {
					[wsId]: [
						{ kind: "doc", id: ids.doc, label: "Roadmap", sheetId: tab },
						{ kind: "block", id: ids.note, label: "Rules", sheetId: tab, blockType: "note" },
						{ kind: "block", id: ids.merged, label: "Merged before", sheetId: gone, blockType: "note" },
						{ kind: "block", id: ids.lost, label: "Deleted", sheetId: gone, blockType: "note" },
					],
					[otherWs]: [{ kind: "block", id: "b-other", label: "Elsewhere", sheetId: tab, blockType: "note" }],
				},
			},
		});

		links.isOnline = () => true;
		links.call = (async () => ({ ok: true })) as never;
		rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
		rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => change(docOf(docId))) as never;
		rooms.settle = (async () => undefined) as never;
		rooms.recheck = (async () => undefined) as never;
		rooms.drop = (() => undefined) as never;
	}, 60_000);
	afterAll(() => t.close());

	test("merging the tab points its pins at the workspace's document, the repair those of tabs merged before, once", async () => {
		expect((await alex.get(`/v1/workspaces/${wsId}/sheets`)).status).toBe(200);
		const pins = await pinsOf(wsId);
		expect(pins.map((pin) => [pin.id, pin.sheetId])).toEqual([
			[ids.doc, null],
			[ids.note, null],
			[ids.merged, null],
			// Not in the workspace's document either: left for the overview to show as gone.
			[ids.lost, gone],
		]);
		expect(pins.some((pin) => pin.sheetId === tab)).toBe(false);
		// Another workspace's pins are not touched.
		expect((await pinsOf(otherWs))[0]!.sheetId).toBe(tab);
		const [row] = await t.deps.db.select({ at: workspace.pinsRepointedAt }).from(workspace).where(eq(workspace.id, wsId));
		expect(row!.at).not.toBeNull();
		expect(await repairPins(t.deps, { id: wsId, runnerId: "x", status: "ready" })).toBe(0);
	});
});
