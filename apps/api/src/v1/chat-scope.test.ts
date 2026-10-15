/**
 * Scoped chats read their own item and nothing else: no pins, blocks or canvases of another tab come along, whatever the
 * message names. The workspace chat is the contrast: the same message there carries them.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName } from "@yard/shared/canvas";
import { type Chat } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasBoard, canvasSheet, chat, chatMessage, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let alex: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;
let runnerId: string;
let repoId: string;
let boardId: string;
let devSheet: string;
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
const prompts: string[] = [];
/** What ends each turn, in order: the runner's `done` event with the agent's exit code. */
const ends: ((info: { code?: number }) => void)[] = [];
const calls: { method: string; params: Record<string, unknown> }[] = [];
const published: { name: string; payload: unknown }[] = [];
/** Blocks of the two tabs the tests pick from. */
const blk = { first: "", pinned: "", left: "", dev: "", canvas: "" };
let canvasSheetId: string;

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
/** The prompt of the turn that starts next. */
const nextPrompt = async (n: number) => {
	await until(() => prompts.length > n && ends.length >= prompts.length, "a turn to start");
	return prompts.at(-1)!;
};
const endTurn = async (chatId: string, code = 0) => {
	ends.at(-1)!({ code });
	await until(async () => (await json<Chat>(await alex.get(`/v1/chats/${chatId}`))).status !== "running", "the turn to end");
};
const note = (doc: Y.Doc, title: string, extra: Record<string, unknown> = {}) => {
	const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
	return block.id;
};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "viewer@northport.dev", role: "member" }));
	viewer = await t.signUp("viewer@northport.dev", "Vera Viewer");
	await viewer.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	outsider = await t.signUp("outsider@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });

	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.24.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: viewer.id, role: "viewer" });
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });
	const [board] = await db.insert(canvasBoard).values({ workspaceId: wsId, name: "Creative", position: 1, createdBy: alex.id }).returning();
	boardId = board!.id;
	const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, boardId, name: "Dev", createdBy: alex.id }).returning();
	devSheet = sheet!.id;

	// Two tabs: the workspace canvas with a note and two pinned notes, and "Dev" with one note.
	const first = docOf(docIds.workspace(wsId));
	blk.first = note(first, "Deploy checklist");
	blk.pinned = note(first, "House rules", { pinned: true });
	blk.left = note(first, "Tone of voice", { pinned: true });
	blk.dev = note(docOf(docIds.sheet(wsId, devSheet)), "Thumbnail worker");
	const [canvas] = await db.insert(canvasSheet).values({ workspaceId: wsId, boardId, name: "Launch plan", kind: "canvas", createdBy: alex.id }).returning();
	canvasSheetId = canvas!.id;
	blk.canvas = note(docOf(docIds.sheet(wsId, canvasSheetId)), "Launch checklist");

	// The runner: documents in memory, turns that keep their prompt and end when the test says so.
	links.isOnline = () => true;
	links.version = () => "0.24.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		return method === "container.copyBlocks" ? { copied: (params.blockIds as string[]).length, merged: 0, conflicts: [] } : { ok: true };
	}) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		prompts.push(params.prompt);
		return { sid: `s${prompts.length}`, runnerId, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void ends.push((info) => listener({ type: "done", code: info.code ?? 0 })), onEnd() {} };
	}) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => {
		const doc = docOf(docId);
		let result: unknown;
		doc.transact(() => {
			result = change(doc);
		});
		return result;
	}) as never;
	rooms.drop = () => {};
	const publish = t.deps.broker.publish.bind(t.deps.broker);
	t.deps.broker.publish = (channel, name, payload, except) => {
		published.push({ name, payload });
		publish(channel, name, payload, except);
	};
}, 60_000);
afterAll(() => t.close());

const PINNED = (id: string) => `[block ${id}]`;

describe("scoped chats do not take context from other items", () => {
	test("the workspace chat takes the pins of its tab and a block of another tab", async () => {
		const { id: chatId } = await json<{ id: string }>(await alex.get(`/v1/workspaces/${wsId}/chat`));
		const n = prompts.length;
		await alex.post(`/v1/chats/${chatId}/messages`, { text: "What is pinned?", blocks: [{ sheetId: devSheet, blockId: blk.dev }] });
		const prompt = await nextPrompt(n);
		expect(prompt).toContain(PINNED(blk.pinned));
		expect(prompt).toContain(PINNED(blk.dev));
		await endTurn(chatId);
	});

	test("a doc chat takes no pin and no block of another tab", async () => {
		const made = await json<{ id: string; scope: string }>(await alex.post(`/v1/workspaces/${wsId}/chats`, { boardId, docId: "doc_0123456789ab" }));
		expect(made.scope).toBe("doc");
		const n = prompts.length;
		await alex.post(`/v1/chats/${made.id}/messages`, { text: "Summarise this doc.", contextBlockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }], contextCanvases: [{ sheetId: canvasSheetId }] });
		const prompt = await nextPrompt(n);
		for (const other of [blk.pinned, blk.left, blk.dev, blk.canvas]) expect(prompt).not.toContain(PINNED(other));
		expect(prompt).not.toContain("Launch checklist");
		await endTurn(made.id);
	});

	test("a block's chat takes nothing of another tab", async () => {
		const made = await json<{ id: string; scope: string }>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: blk.dev, sheetId: devSheet }));
		expect(made.scope).toBe("prototype");
		const n = prompts.length;
		await alex.post(`/v1/chats/${made.id}/messages`, { text: "What is on the other tab?", blocks: [{ sheetId: null, blockId: blk.first }], contextCanvases: [{ sheetId: canvasSheetId }] });
		const prompt = await nextPrompt(n);
		for (const other of [blk.first, blk.pinned, blk.left, blk.canvas]) expect(prompt).not.toContain(PINNED(other));
		await endTurn(made.id);
	});

	test("a canvas chat reads its own canvas, and no pin or block of another tab", async () => {
		const made = await json<{ id: string; scope: string; sheetId: string | null }>(await alex.post(`/v1/workspaces/${wsId}/chats`, { canvasId: canvasSheetId }));
		expect(made).toMatchObject({ scope: "canvas", sheetId: canvasSheetId });
		const n = prompts.length;
		await alex.post(`/v1/chats/${made.id}/messages`, { text: "Plan the launch.", contextBlockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }] });
		const prompt = await nextPrompt(n);
		expect(prompt).toContain("Launch checklist");
		for (const other of [blk.first, blk.pinned, blk.left, blk.dev]) expect(prompt).not.toContain(PINNED(other));
		await endTurn(made.id);
	});
});
