/**
 * Boards went (`apps/api/src/lib/docs-merge.ts`), end to end: a workspace as the migration left it, with the
 * documents of docs of three other boards — one open with docs, a prototype, a note, a connector and what points at
 * it (a doc chat, a prototype's chat, a project, a draft monitor, a feedback link), one that was restricted, one that never
 * had docs. Reading the sheets merges those with docs into the workspace's own document with the same ids, points
 * everything at it there and archives the old tabs; the one without docs is a canvas. Reading again changes nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { addBlock, addDoc, connectBlocks, docFilePrefix, docIds, getBlock, getDoc, noteFragmentName, pageFragment, readBlocks, readDocs, readEdges, settingsMap } from "@yard/shared/canvas";
import { DEFAULT_ALERT_SETTINGS, type Library, type Sheet } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const schema = await import("../../api/src/db/schema/index.ts");
const { EMPTY_ALERT_STATE } = await import("../../api/src/db/schema/monitors.ts");
const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");

let stack: TestStack;
let alex: Person;
let hannah: Person;
let orgId: string;
let wsId: string;
let home: string;
let runner: { runnerId: string; test: TestRunner };

const rooms = () => stack.api.deps.rooms;
const db = () => stack.api.deps.db;
const sheets = (who: Person) => who.json<{ sheets: Sheet[] }>(`/v1/workspaces/${wsId}/sheets`).then((r) => r.sheets);

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	home = runner.test.runner.account(wsId).home;
}, 60_000);
afterAll(() => stack.stop());

test("an open board's docs join the workspace's with the same ids; one that was restricted too, its data whole and open to every member; one without docs is kept as an unlisted canvas", async () => {
	const { canvasSheet, chat, container, cronMonitor, feedbackEntry } = schema;
	const tab = async (name: string) => (await db().insert(canvasSheet).values({ workspaceId: wsId, name, kind: "tab", createdBy: alex.id }).returning())[0]!;
	// The workspace's own docs.
	const mine = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => {
		settingsMap(doc).set("docsVersion", 1);
		return addDoc(doc, { title: "Roadmap" }).id;
	});

	// Research: a board's docs with their library.
	const research = await tab("Research");
	const held = await rooms().edit(docIds.sheet(wsId, research.id), runner.runnerId, (doc) => {
		settingsMap(doc).set("docsVersion", 1);
		const proto = addBlock(doc, { type: "prototype", x: 0, y: 0, title: "Asset grid", request: { what: "Asset grid" } });
		const note = addBlock(doc, { type: "note", x: 400, y: 0, title: "Editors" });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Editors\n\nTiptap or Lexical.\n", "test");
		connectBlocks(doc, proto.id, note.id);
		const meta = addDoc(doc, { title: "Editors compared" });
		applyMarkdownToFragment(pageFragment(doc, meta.id), `Which editor do we pick?\n\n[[block:${note.id}]](Editors)\n\n[[block:${proto.id}]](Asset grid)\n`, "test");
		return { docId: meta.id, proto: proto.id, note: note.id };
	});
	// What points at it: the doc's chat, the prototype's own chat, a project made there, a draft placed there, a feedback link.
	const [docChat] = await db().insert(chat).values({ workspaceId: wsId, userId: alex.id, docId: held.docId, sheetId: research.id, scope: "doc" }).returning();
	const [protoChat] = await db().insert(chat).values({ workspaceId: wsId, userId: alex.id, blockId: held.proto, sheetId: research.id, blockTitle: "Asset grid" }).returning();
	const [project] = await db().insert(container).values({ workspaceId: wsId, slug: "asset-grid", title: "Asset grid", instructions: "Build it", status: "ready", sourceSheetId: research.id, createdBy: alex.id }).returning();
	const [draft] = await db().insert(cronMonitor).values({ orgId, workspaceId: wsId, name: "Nightly import", pingToken: "ping-token-merge-000000000001", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, liveAt: null, docId: docIds.sheet(wsId, research.id) }).returning();
	const [entry] = await db().insert(feedbackEntry).values({ orgId, workspaceId: wsId, source: "api", kind: "feature", title: "A grid", body: "Please", made: [{ kind: "prototype", id: held.proto, title: "Asset grid", sheetId: research.id, byId: alex.id, byName: "Alex Kim", at: new Date().toISOString() }] }).returning();
	await until(() => existsSync(join(home, "sheets", research.id, "docs", `${docFilePrefix(held.docId)}-editors-compared.md`)), 10_000, "the board's doc file");

	// Hiring: was restricted, with a chat beside its doc.
	const hiring = await tab("Hiring");
	const secretDoc = await rooms().edit(docIds.sheet(wsId, hiring.id), runner.runnerId, (doc) => {
		settingsMap(doc).set("docsVersion", 1);
		return addDoc(doc, { title: "Candidates" }).id;
	});
	const [hiringChat] = await db().insert(chat).values({ workspaceId: wsId, userId: alex.id, docId: secretDoc, sheetId: hiring.id, scope: "doc" }).returning();
	// Sketches: a board never opened since docs: blocks on a canvas, no docs.
	const sketches = await tab("Sketches");
	const sketch = await rooms().edit(docIds.sheet(wsId, sketches.id), runner.runnerId, (doc) => addBlock(doc, { type: "note", x: 0, y: 0, title: "Sketch" }).id);

	// None is listed (sheets were removed). One without docs becomes an old extra canvas: kept, its blocks whole.
	const listed = (await sheets(alex)).map((s) => s.id);
	for (const gone of [research, hiring, sketches]) expect(listed).not.toContain(gone.id);
	expect((await db().select({ kind: canvasSheet.kind }).from(canvasSheet).where(eq(canvasSheet.id, sketches.id)))[0]).toEqual({ kind: "canvas" });
	expect(readBlocks(await rooms().read(docIds.sheet(wsId, sketches.id), runner.runnerId, (doc) => doc)).map((b) => b.id)).toEqual([sketch]);

	// The docs, their pages, the library and the connector are the workspace's now, with the same ids.
	const merged = await rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => ({
		docs: readDocs(doc).map((d) => [d.id, d.title]),
		page: fragmentToMarkdown(pageFragment(doc, held.docId)),
		proto: getBlock(doc, held.proto),
		note: fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(held.note))),
		edge: readEdges(doc).some((e) => e.from === held.proto && e.to === held.note),
	}));
	expect(merged.docs).toEqual([
		[mine, "Roadmap"],
		[held.docId, "Editors compared"],
		[secretDoc, "Candidates"],
	]);
	for (const link of [`[[block:${held.note}]](Editors)`, `[[block:${held.proto}]](Asset grid)`]) expect(merged.page).toContain(link);
	expect(merged.proto).toMatchObject({ type: "prototype", title: "Asset grid" });
	expect(merged.note).toContain("Tiptap or Lexical.");
	expect(merged.edge).toBe(true);
	// The runner writes them out at the workspace root, and keeps the old tab's files in its history.
	await until(() => existsSync(join(home, "docs", `${docFilePrefix(held.docId)}-editors-compared.md`)), 10_000, "the doc's file at the workspace root");
	expect(readFileSync(join(home, "docs", `${docFilePrefix(held.docId)}-editors-compared.md`), "utf8")).toContain("Which editor do we pick?");
	await until(() => existsSync(join(home, ".yard", "archive", "sheets", research.id)), 10_000, "the old tab archived");
	expect(existsSync(join(home, "sheets", research.id))).toBe(false);

	// Everything that pointed at the tab points at the workspace's own document.
	expect((await db().select().from(chat).where(eq(chat.id, docChat!.id)))[0]).toMatchObject({ sheetId: null, scope: null, docId: held.docId, closedAt: null });
	expect((await db().select().from(chat).where(eq(chat.id, protoChat!.id)))[0]).toMatchObject({ sheetId: null, blockId: held.proto, closedAt: null });
	expect((await db().select().from(container).where(eq(container.id, project!.id)))[0]!.sourceSheetId).toBeNull();
	expect((await db().select().from(cronMonitor).where(eq(cronMonitor.id, draft!.id)))[0]!.docId).toBe(docIds.workspace(wsId));
	expect((await db().select().from(feedbackEntry).where(eq(feedbackEntry.id, entry!.id)))[0]!.made[0]).toMatchObject({ id: held.proto, sheetId: null });
	expect(await alex.json<{ chats: { id: string; docId: string | null }[] }>(`/v1/workspaces/${wsId}/chats?doc=${held.docId}`)).toMatchObject({ chats: [{ id: docChat!.id, docId: held.docId }] });

	// One list of docs and prototypes, all in the workspace's own document, the same for every member.
	const library = await alex.json<Library>(`/v1/workspaces/${wsId}/library`);
	expect(library.docs.map((d) => [d.id, d.sheetId])).toEqual([
		[mine, null],
		[held.docId, null],
		[secretDoc, null],
	]);
	expect(library.prototypes.map((p) => [p.id, p.sheetId])).toEqual([[held.proto, null]]);
	expect((await hannah.json<Library>(`/v1/workspaces/${wsId}/library`)).docs.map((d) => d.id)).toEqual([mine, held.docId, secretDoc]);
	// Its chat came along, and she opens it.
	expect((await db().select().from(chat).where(eq(chat.id, hiringChat!.id)))[0]).toMatchObject({ docId: secretDoc, sheetId: null });
	expect((await hannah.request(`/v1/chats/${hiringChat!.id}`)).status).toBe(200);
	expect(await rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => getDoc(doc, secretDoc)?.title)).toBe("Candidates");

	// Reading again changes nothing: no doc or block twice.
	await sheets(alex);
	const again = await rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => ({ docs: readDocs(doc).length, protos: readBlocks(doc).filter((b) => b.id === held.proto).length }));
	expect(again).toEqual({ docs: 3, protos: 1 });
}, 90_000);
