/**
 * Investigations (spec phase 4) and context blocks of several tabs (phase 2, step 7), against a stand-in runner.
 *
 * An investigation is a board tab of kind `investigation` with a chat bound to it: creating one makes both and sends
 * the question as the chat's first turn, in the prompt mode `investigate`. The tab's state follows the chat's turns.
 * Going on from one makes a project (work, spec) or a prototype block with the tab's blocks as context. Deleting the
 * tab closes the chat. A project and a chat message take blocks of two tabs, each read from its own tab, and leave
 * out the pinned blocks the person removed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName, readBlocks, readEdges, readSettings } from "@yard/shared/canvas";
import { type Chat, type Container, type ContinueInvestigationResult, DEFAULT_ALERT_SETTINGS, FlowStep, type Investigation, type Sheet } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasBoard, canvasSheet, chat, chatMessage, flow, flowRun, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const QUESTION = "Why are thumbnails regenerated on every deploy?";

let t: TestApp;
let alex: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;
let runnerId: string;
let repoId: string;
let boardId: string;
let devSheet: string;
let flowId: string;
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
const prompts: string[] = [];
/** What ends each turn, in order: the runner's `done` event with the agent's exit code. */
const ends: ((info: { code?: number }) => void)[] = [];
const calls: { method: string; params: Record<string, unknown> }[] = [];
const published: { name: string; payload: unknown }[] = [];
/** Blocks of the two tabs the tests pick from. */
const blk = { first: "", pinned: "", left: "", dev: "" };
let made: Investigation;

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
const investigation = async (sheetId: string) => (await json<{ investigations: Investigation[] }>(await alex.get(`/v1/workspaces/${wsId}/investigations`))).investigations.find((i) => i.sheetId === sheetId)!;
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
	const [flw] = await db.insert(flow).values({ orgId, workspaceId: wsId, name: "Thumbnail API", steps: [FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "https://api.northport.dev/thumbs/health" })], webhookToken: "hook-token-0000000000000000", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE }).returning();
	flowId = flw!.id;
	await db.insert(flowRun).values({ flowId, workspaceId: wsId, status: "failed", triggeredBy: "schedule", failedStep: 0 });

	// Two tabs: the workspace canvas with a note and two pinned notes, and "Dev" with one note.
	const first = docOf(docIds.workspace(wsId));
	blk.first = note(first, "Deploy checklist");
	blk.pinned = note(first, "House rules", { pinned: true });
	blk.left = note(first, "Tone of voice", { pinned: true });
	blk.dev = note(docOf(docIds.sheet(wsId, devSheet)), "Thumbnail worker");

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

describe("an investigation", () => {
	test("a viewer and a member of another organization cannot start one", async () => {
		expect((await viewer.post(`/v1/workspaces/${wsId}/investigations`, { question: QUESTION })).status).toBe(403);
		expect((await outsider.post(`/v1/workspaces/${wsId}/investigations`, { question: QUESTION })).status).toBe(404);
		// A block on a tab that does not exist, a repository that is not mounted and a monitor of nobody's are refused before anything is made.
		expect((await alex.post(`/v1/workspaces/${wsId}/investigations`, { question: QUESTION, blocks: [{ sheetId: "sht_nope", blockId: "blk_x" }] })).status).toBe(404);
		expect((await alex.post(`/v1/workspaces/${wsId}/investigations`, { question: QUESTION, repos: [{ repoId: "rpo_nope" }] })).status).toBe(404);
		expect((await alex.post(`/v1/workspaces/${wsId}/investigations`, { question: QUESTION, monitorIds: ["flw_nope"] })).status).toBe(404);
		expect(await t.deps.db.select().from(canvasSheet).where(eq(canvasSheet.kind, "investigation"))).toHaveLength(0);
	});

	test("creating one makes the tab, a chat bound to it, and sends the question in the investigate mode with blocks of two tabs", async () => {
		const n = prompts.length;
		const res = await alex.post(`/v1/workspaces/${wsId}/investigations`, {
			question: QUESTION,
			boardId,
			blocks: [
				{ sheetId: null, blockId: blk.first },
				{ sheetId: devSheet, blockId: blk.dev },
			],
			repos: [{ repoId, mode: "readonly" }],
			attachments: [".yard/attachments/deploy-log.txt"],
			monitorIds: [flowId],
			excludedPins: [blk.left],
		});
		expect(res.status).toBe(200);
		made = await json<Investigation>(res);
		expect(made).toMatchObject({ boardId, boardName: "Creative", question: QUESTION, state: "running", name: "Why are thumbnails regenerated on every deploy?", error: null, finishedAt: null });
		expect(made.sheetId).toStartWith("sht_");
		expect(made.chatId).toStartWith("cht_");

		// The tab is a sheet of kind `investigation`; the chat is bound to it and is not one of the workspace's chat tabs.
		const { sheets } = await json<{ sheets: Sheet[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
		const tab = sheets.find((s) => s.id === made.sheetId)!;
		expect(tab).toMatchObject({ kind: "investigation", boardId, investigation: { question: QUESTION, chatId: made.chatId, state: "running", blocksPosted: null } });
		expect(sheets.find((s) => s.id === devSheet)).toMatchObject({ kind: "tab", investigation: null });
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!));
		expect(row).toMatchObject({ sheetId: made.sheetId, blockId: null, containerId: null });
		expect((await json<{ chats: { id: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/chats`))).chats.map((c) => c.id)).not.toContain(made.chatId!);
		expect(await json<Chat>(await alex.get(`/v1/chats/${made.chatId}`))).toMatchObject({ sheetId: made.sheetId, blockId: null });
		// The repository to read is on the tab as a repository block.
		expect(readBlocks(docOf(docIds.sheet(wsId, made.sheetId))).map((b) => (b.type === "repo" ? b.slug : b.type))).toEqual(["atlas"]);

		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain(`\`cd sheets/${made.sheetId}\` first`);
		expect(prompt).toContain("on the tab already, as a repository block: `repos/atlas`");
		// Each block is read from its own tab's document.
		expect(prompt).toContain(`- NOTE “Deploy checklist” — canvas/${blk.first}.md (on the tab “Canvas”) [block ${blk.first}]`);
		expect(prompt).toContain(`- NOTE “Thumbnail worker” — sheets/${devSheet}/canvas/${blk.dev}.md (on the tab “Dev”) [block ${blk.dev}]`);
		expect(prompt).toContain("About Thumbnail worker.");
		// Pins are context as always, except the one the person took out.
		expect(prompt).toContain(`[block ${blk.pinned}]`);
		expect(prompt).not.toContain(`[block ${blk.left}]`);
		expect(prompt).not.toContain("Tone of voice");
		// The flow given as context: its name, steps and last failing run.
		expect(prompt).toContain(`- FLOW “Thumbnail API” — yard flow show ${flowId}`);
		expect(prompt).toContain("1. GET https://api.northport.dev/thumbs/health");
		expect(prompt).toContain("Last failed run");
		// Attachments go with the request; nothing of them is put on a board.
		expect(prompt).toContain("<attachments>\n- .yard/attachments/deploy-log.txt\n</attachments>");
		expect(prompt).toEndWith(`<message>\n${QUESTION}\n</message>`);
		const [asked] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, made.chatId!));
		expect(asked!.meta.context).toEqual(expect.arrayContaining([{ id: blk.first, type: "note", title: "Deploy checklist", sheetId: null }, { id: blk.dev, type: "note", title: "Thumbnail worker", sheetId: devSheet }]));
		expect(asked!.meta.excludedPins).toEqual([blk.left]);
	});

	test("the list gives the ones a person may see, newest first, with board and state", async () => {
		const list = (await json<{ investigations: Investigation[] }>(await viewer.get(`/v1/workspaces/${wsId}/investigations`))).investigations;
		expect(list.map((i) => i.sheetId)).toEqual([made.sheetId]);
		expect(list[0]).toMatchObject({ boardId, boardName: "Creative", state: "running", createdBy: { id: alex.id, name: "Alex Kim" } });
		expect((await outsider.get(`/v1/workspaces/${wsId}/investigations`)).status).toBe(404);
		// A restricted investigation is only listed for the people on its list (and workspace owners).
		await t.deps.db.update(canvasSheet).set({ access: "restricted" }).where(eq(canvasSheet.id, made.sheetId));
		expect((await json<{ investigations: Investigation[] }>(await viewer.get(`/v1/workspaces/${wsId}/investigations`))).investigations).toEqual([]);
		expect((await json<{ investigations: Investigation[] }>(await alex.get(`/v1/workspaces/${wsId}/investigations`))).investigations).toHaveLength(1);
		await t.deps.db.update(canvasSheet).set({ access: "workspace" }).where(eq(canvasSheet.id, made.sheetId));
	});

	test("the turn's end sets the state: finished with the blocks posted, and everyone's tabs are told", async () => {
		// The agent posted its notes onto the tab.
		const tabDoc = docOf(docIds.sheet(wsId, made.sheetId));
		for (const title of ["Answer", "What it found", "Open questions"]) note(tabDoc, title);
		const told = published.length;
		await endTurn(made.chatId!);
		await until(async () => (await investigation(made.sheetId)).state !== "running", "the investigation to finish");
		const done = await investigation(made.sheetId);
		expect(done).toMatchObject({ state: "finished", error: null, blocksPosted: 4 });
		expect(done.finishedAt).not.toBeNull();
		expect(published.slice(told).some((p) => p.name === "sheets.changed")).toBe(true);
	});

	test("a follow-up in the same chat runs in the same mode on the same tab and sets it running again; an error fails it", async () => {
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "Does the worker do the same?" })).status).toBe(200);
		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain("This message is a follow-up in the same investigation.");
		// A follow-up reads the investigation's own tab: the pins of the other tabs were its starting input only.
		expect(prompt).not.toContain(`[block ${blk.pinned}]`);
		expect(prompt).toContain(`\`cd sheets/${made.sheetId}\` first`);
		expect((await investigation(made.sheetId)).state).toBe("running");
		await endTurn(made.chatId!, 1);
		await until(async () => (await investigation(made.sheetId)).state !== "running", "the investigation to fail");
		expect(await investigation(made.sheetId)).toMatchObject({ state: "failed", error: "The agent exited with code 1." });
		// Its chat cannot be closed or cleared apart from its tab.
		expect(await json<{ code: string }>(await alex.delete(`/v1/chats/${made.chatId}`))).toMatchObject({ code: "investigation_chat" });
	});

	test("going on makes a project (work, spec) or a prototype block, with every block of the tab as context", async () => {
		const tabDocId = docIds.sheet(wsId, made.sheetId);
		const onTab = readBlocks(docOf(tabDocId)).map((b) => b.id);
		expect((await viewer.post(`/v1/investigations/${made.sheetId}/continue`, { as: "work" })).status).toBe(403);
		expect((await outsider.post(`/v1/investigations/${made.sheetId}/continue`, { as: "work" })).status).toBe(404);
		// A tab that is no investigation is not one.
		expect(await json<{ code: string }>(await alex.post(`/v1/investigations/${devSheet}/continue`, { as: "work" }))).toMatchObject({ code: "investigation_not_found" });

		// The agent's reply ended with a suggested next step.
		const [card] = await t.deps.db.insert(chatMessage).values({ chatId: made.chatId!, seq: 90, role: "agent", text: "Done.", meta: { actions: [{ kind: "next", title: "Cache the thumbnails", why: "They are rebuilt on every deploy.", suggest: "work" }] } }).returning();

		const work = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${made.sheetId}/continue`, { as: "work", suggestion: "Cache the thumbnails", text: "Keep the cache key per asset." }));
		if (work.kind !== "project") throw new Error("expected a project");
		expect(work.container).toMatchObject({ flow: "direct", workspaceId: wsId });
		expect(work.container.instructions).toContain("Cache the thumbnails");
		expect(work.container.instructions).toContain("Keep the cache key per asset.");
		expect(work.container.instructions).toContain(`This follows the investigation “${QUESTION}”`);
		expect(work.container.links).toEqual(expect.arrayContaining(onTab));
		// The repository on the tab is checked out in the project.
		expect(work.container.repos.map((r) => r.slug)).toEqual(["atlas"]);
		// The card it was started from says a project was made.
		await until(async () => ((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.id, card!.id)))[0]!.meta.specsCreated ?? []).length === 1, "the card to be marked");
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.id, card!.id)))[0]!.meta.specsCreated).toEqual([{ index: 0, containerId: work.container.id }]);

		const spec = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${made.sheetId}/continue`, { as: "spec" }));
		if (spec.kind !== "project") throw new Error("expected a project");
		expect(spec.container.flow).toBe("spec");
		expect(spec.container.instructions).toStartWith(`Act on the investigation: ${QUESTION}`);

		const n = prompts.length;
		const proto = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${made.sheetId}/continue`, { as: "prototype", suggestion: "Show the cache state in the asset list" }));
		if (proto.kind !== "prototype") throw new Error("expected a prototype");
		expect(proto.sheetId).toBe(made.sheetId);
		const block = readBlocks(docOf(tabDocId)).find((b) => b.id === proto.blockId)!;
		expect(block).toMatchObject({ type: "prototype", title: "Show the cache state in the asset list", request: { what: "Show the cache state in the asset list" } });
		// Connected to what it is made from: every block the tab had.
		expect(readEdges(docOf(tabDocId)).filter((e) => e.from === proto.blockId).map((e) => e.to).sort()).toEqual([...onTab].sort());
		// Its own chat got the request, with those blocks as context.
		const [own] = await t.deps.db.select().from(chat).where(eq(chat.id, proto.chatId));
		expect(own).toMatchObject({ blockId: proto.blockId, sheetId: made.sheetId });
		await until(() => prompts.slice(n).some((p) => p.includes("Make a prototype: Show the cache state in the asset list")), "the prototype's first turn");
		const asked = prompts.slice(n).find((p) => p.includes("Make a prototype: Show the cache state"))!;
		expect(asked).toContain(`yard-canvas prototype <dir> --block ${proto.blockId} --sheet ${made.sheetId}`);
		for (const id of onTab) expect(asked).toContain(`[block ${id}]`);
	});

	test("deleting the tab closes its chat", async () => {
		expect((await viewer.delete(`/v1/sheets/${made.sheetId}`)).status).toBe(403);
		expect((await alex.delete(`/v1/sheets/${made.sheetId}`)).status).toBe(200);
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!));
		expect(row!.closedAt).not.toBeNull();
		// Its messages are kept, and nothing more is written in it.
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, made.chatId!))).length).toBeGreaterThan(1);
		expect(await json<{ code: string }>(await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "One more thing" }))).toMatchObject({ code: "chat_closed" });
		expect((await json<{ investigations: Investigation[] }>(await alex.get(`/v1/workspaces/${wsId}/investigations`))).investigations).toEqual([]);
		expect(calls.some((c) => c.method === "doc.archive" && c.params.sheet === made.sheetId)).toBe(true);
	});

	test("one whose agent posts nothing fails and says so", async () => {
		const n = prompts.length;
		const empty = await json<Investigation>(await alex.post(`/v1/workspaces/${wsId}/investigations`, { question: "Is the upload limit enforced on the server?\nI could not find it." }));
		// Named from the question's first line; with no repository asked for and none pinned, none is put on the tab.
		expect(empty.name).toBe("Is the upload limit enforced on the server?");
		expect(empty.boardName).toBe("Board");
		const prompt = await nextPrompt(n);
		expect(prompt).toContain("No repository was named");
		await endTurn(empty.chatId!);
		await until(async () => (await investigation(empty.sheetId)).state !== "running", "the investigation to fail");
		expect(await investigation(empty.sheetId)).toMatchObject({ state: "failed", error: "The agent finished without posting anything to the tab.", blocksPosted: 0 });
	}, 20_000);
});

describe("blocks of several tabs", () => {
	test("a chat message takes blocks of two tabs, each read from its own tab, and leaves out a pin that was removed", async () => {
		const { id: chatId } = await json<{ id: string }>(await alex.get(`/v1/workspaces/${wsId}/chat`));
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${chatId}/messages`, { text: "What do these two say about deploys?", contextBlockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }, { sheetId: "sht_nobodys", blockId: "blk_x" }], excludedPins: [blk.left] })).status).toBe(200);
		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=chat -->");
		expect(prompt).toContain(`- NOTE “Deploy checklist” — canvas/${blk.first}.md [block ${blk.first}]`);
		expect(prompt).toContain(`- NOTE “Thumbnail worker” — sheets/${devSheet}/canvas/${blk.dev}.md (on the tab “Dev”) [block ${blk.dev}]`);
		expect(prompt).toContain("### Thumbnail worker");
		expect(prompt).toContain(`[block ${blk.pinned}]`);
		expect(prompt).not.toContain(`[block ${blk.left}]`);
		const asked = (await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId))).find((m) => m.role === "user")!;
		expect(asked.meta.context).toEqual(expect.arrayContaining([{ id: blk.first, type: "note", title: "Deploy checklist" }, { id: blk.dev, type: "note", title: "Thumbnail worker", sheetId: devSheet }]));
		await endTurn(chatId);

		// Without `excludedPins` the pin is context again.
		const m = prompts.length;
		await alex.post(`/v1/chats/${chatId}/messages`, { text: "And the tone?", blocks: [{ sheetId: null, blockId: blk.first }] });
		const again = await nextPrompt(m);
		expect(again).toContain(`[block ${blk.left}]`);
		expect(again).toContain(`[block ${blk.first}]`);
		await endTurn(chatId);
	});

	test("a project takes blocks of two tabs, links each from its own tab, and starts with the removed pins left out", async () => {
		// A tab the creator may not open is refused, not skipped.
		expect((await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Speed up deploys.", start: false, blocks: [{ sheetId: "sht_nobodys", blockId: "blk_x" }] })).status).toBe(404);
		const before = calls.length;
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Speed up deploys.", start: false, blockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }], excludedPins: [blk.left] });
		expect(res.status).toBe(200);
		const ctr = await json<Container>(res);
		// Both picked blocks and the pins are linked; the removed pin is linked too, and left out of the context.
		expect(ctr.links).toEqual(expect.arrayContaining([blk.first, blk.dev, blk.pinned, blk.left]));
		await until(() => calls.slice(before).some((c) => c.method === "container.copyBlocks"), "the other tab's block to be linked");
		const created = calls.slice(before).find((c) => c.method === "container.create")!;
		expect(created.params.blockIds).toEqual(expect.arrayContaining([blk.first, blk.pinned, blk.left]));
		expect(created.params.blockIds).not.toContain(blk.dev);
		expect(calls.slice(before).find((c) => c.method === "container.copyBlocks")!.params).toMatchObject({ slug: ctr.slug, direction: "link", blockIds: [blk.dev], sheet: devSheet });
		await until(() => readSettings(docOf(docIds.container(wsId, ctr.slug))).excludedPins.length > 0, "the excluded pins to be set");
		expect(readSettings(docOf(docIds.container(wsId, ctr.slug))).excludedPins).toEqual([blk.left]);
	});
});
