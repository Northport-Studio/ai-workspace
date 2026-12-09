/**
 * Scoped chats read their own item: a doc's chat takes no pins or blocks of another tab,
 * whatever the message names. A block's own chat (a prototype's) reads what it is sent, as its input, but not the
 * pins of the other tabs.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, addDoc, docIds, noteFragmentName, pageFragment } from "@yard/shared/canvas";
import { type Chat } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type * as Y from "yjs";
import { canvasSheet, repo, workspaceRepo } from "../db/schema/index.ts";
import { fakeRunner, until, type FakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let devSheet: string;
let fake: FakeRunner;
const docOf = (docId: string) => fake.docOf(docId);
/** Blocks of the two tabs the tests pick from. */
const blk = { first: "", pinned: "", left: "", dev: "" };

/** The prompt of the turn that starts next. */
const nextPrompt = async (n: number) => {
	await until(() => fake.prompts.length > n && fake.ends.length >= fake.prompts.length, "a turn to start");
	return fake.prompts.at(-1)!;
};
const endTurn = async (chatId: string, code = 0) => {
	fake.ends.at(-1)!({ code });
	await until(async () => (await json<Chat>(alex.get(`/v1/chats/${chatId}`))).status !== "running", "the turn to end");
};
const note = (doc: Y.Doc, title: string, extra: Record<string, unknown> = {}) => {
	const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
	return block.id;
};

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "asset-library", name: "Asset library", runnerId });
	// The runner: documents in memory, turns that keep their prompt and end when the test says so.
	fake = fakeRunner(t, runnerId);
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready", head: "1111111" });
	const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Dev", kind: "tab", createdBy: alex.id }).returning();
	devSheet = sheet!.id;

	// Two tabs: the workspace canvas with a note and two notes an old canvas pin still flags, and "Dev" with one note.
	const first = docOf(docIds.workspace(wsId));
	blk.first = note(first, "Deploy checklist");
	blk.pinned = note(first, "House rules", { pinned: true });
	blk.left = note(first, "Tone of voice", { pinned: true });
	blk.dev = note(docOf(docIds.sheet(wsId, devSheet)), "Thumbnail worker");
}, 60_000);
afterAll(() => t.close());

const TOLD = (id: string) => `[block ${id}]`;

describe("scoped chats do not take context from other items", () => {
	test("a block's own chat takes a block of another tab, and no old pin of its own", async () => {
		const { id: chatId } = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: blk.left, sheetId: null }));
		const n = fake.prompts.length;
		await alex.post(`/v1/chats/${chatId}/messages`, { text: "What is there?", blocks: [{ sheetId: devSheet, blockId: blk.dev }] });
		const prompt = await nextPrompt(n);
		expect(prompt).not.toContain(TOLD(blk.pinned));
		expect(prompt).toContain(TOLD(blk.dev));
		await endTurn(chatId);
	});

	test("a doc chat takes no block of another tab", async () => {
		const made = await json<{ id: string; scope: string }>(await alex.post(`/v1/workspaces/${wsId}/chats`, { docId: "doc_0123456789ab" }));
		expect(made.scope).toBe("doc");
		const n = fake.prompts.length;
		await alex.post(`/v1/chats/${made.id}/messages`, { text: "Summarise this doc.", contextBlockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }] });
		const prompt = await nextPrompt(n);
		for (const other of [blk.pinned, blk.left, blk.dev]) expect(prompt).not.toContain(TOLD(other));
		await endTurn(made.id);
	});

	test("a block's own chat reads what it is sent: a block of another tab and a doc", async () => {
		const home = docOf(docIds.workspace(wsId));
		const brief = addDoc(home, { title: "Prototype brief" });
		applyMarkdownToFragment(pageFragment(home, brief.id), "What the login page must show.\n", "test");
		const made = await json<{ id: string; scope: string }>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: blk.dev, sheetId: devSheet }));
		expect(made.scope).toBe("prototype");
		const n = fake.prompts.length;
		await alex.post(`/v1/chats/${made.id}/messages`, { text: "Refine it with these.", blocks: [{ sheetId: null, blockId: blk.first }], contextDocs: [{ docId: brief.id, whole: true }] });
		const prompt = await nextPrompt(n);
		expect(prompt).toContain(TOLD(blk.first));
		expect(prompt).toContain(`DOC “Prototype brief” [doc ${brief.id}] — docs/`);
		for (const other of [blk.pinned, blk.left]) expect(prompt).not.toContain(TOLD(other));
		await endTurn(made.id);
	});

	test("a doc given to a workspace chat, a doc's chat and a prototype's own chat gives the same files: the doc and all it depends on", async () => {
		const home = docOf(docIds.workspace(wsId));
		const brand = addDoc(home, { title: "Brand guide" });
		const proto = addBlock(home, { type: "prototype", x: 0, y: 0, title: "Login", dir: "prototypes/login", round: 1, screens: [{ id: "form", name: "Form", page: "prototypes/login/round-1/form.html", image: "prototypes/login/round-1/shots/form.png" }], comments: [{ id: "c1", screen: "form", text: "Bigger", author: "Alex", at: "2026-10-01T10:00:00.000Z", attachments: [{ kind: "file", path: "uploads/ref.png", name: "ref.png" }, { kind: "doc", id: brand.id, name: "Brand guide" }] }] });
		const plan = addDoc(home, { title: "Launch brief" });
		applyMarkdownToFragment(pageFragment(home, plan.id), `The login: [[block:${proto.id}]](Login)\n`, "test");
		/** The doc's part of the context: its line and everything indented under it. */
		const docPart = (prompt: string) => {
			const lines = prompt.slice(prompt.indexOf("<context>"), prompt.indexOf("</context>")).split("\n");
			const at = lines.findIndex((l) => l.startsWith(`- DOC “Launch brief” [doc ${plan.id}]`));
			const out = [lines[at]!];
			for (const line of lines.slice(at + 1)) if (line.startsWith("  ")) out.push(line);
			else break;
			return out;
		};
		const send = async (chatId: string) => {
			const n = fake.prompts.length;
			await alex.post(`/v1/chats/${chatId}/messages`, { text: "Use the brief.", contextDocs: [{ docId: plan.id, whole: true }] });
			const prompt = await nextPrompt(n);
			await endTurn(chatId);
			return docPart(prompt);
		};
		const docChat = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/chats`, { docId: plan.id }));
		const blockChat = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: proto.id, sheetId: null }));
		const fromDoc = await send(docChat.id);
		expect(fromDoc.join("\n")).toContain("prototypes/login/round-1/form.html");
		expect(fromDoc.join("\n")).toContain("uploads/ref.png");
		expect(fromDoc.join("\n")).toContain(`DOC “Brand guide” [doc ${brand.id}]`);
		expect(await send(blockChat.id)).toEqual(fromDoc);
	});
});
