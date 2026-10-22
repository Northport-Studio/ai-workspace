/**
 * Investigations (spec phase 4) and context blocks of several tabs (phase 2, step 7), against a stand-in runner.
 *
 * An investigation answers in a doc of the workspace: creating one adds the doc (the question and empty Answer, What it
 * found and Open questions sections), keeps its record as a sheet of kind `investigation` (with the repositories to
 * read) and a chat bound to that record that is also the doc's, and sends the question as the chat's first turn, in
 * the prompt mode `investigate`. It is finished when the doc's Answer section has text. Going on from one makes a
 * project (work, spec) with the doc as context, or a prototype placed in the doc. Deleting the record closes the chat.
 * One from before, with no doc, still posts to its tab and is counted by its blocks. A project and a chat message take blocks of two tabs, each read from its own tab, and leave
 * out the pinned blocks the person removed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docFilePrefix, docIds, noteFragmentName, pageFragment, readBlocks, readDocs, readSettings, settingsMap } from "@yard/shared/canvas";
import { type Chat, type Container, type ContinueInvestigationResult, DEFAULT_ALERT_SETTINGS, FlowStep, type Investigation, type Sheet } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, chat, chatMessage, flow, flowRun, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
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
/** An investigation's doc page as Markdown, from the workspace's own document. */
const page = (docId: string) => fragmentToMarkdown(pageFragment(docOf(docIds.workspace(wsId)), docId));
/** The agent's edit of the doc's file, as the runner brings it into the workspace's document. */
const write = (docId: string, markdown: string) => {
	const doc = docOf(docIds.workspace(wsId));
	doc.transact(() => applyMarkdownToFragment(pageFragment(doc, docId), markdown, "file"));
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
	// "Dev" is a restricted document of docs kept apart from the workspace's own: blocks of it are picked singly.
	const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Dev", kind: "tab", access: "restricted", createdBy: alex.id }).returning();
	devSheet = sheet!.id;
	const [flw] = await db.insert(flow).values({ orgId, workspaceId: wsId, name: "Thumbnail API", steps: [FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "https://api.northport.dev/thumbs/health" })], webhookToken: "hook-token-0000000000000000", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE }).returning();
	flowId = flw!.id;
	await db.insert(flowRun).values({ flowId, workspaceId: wsId, status: "failed", triggeredBy: "schedule", failedStep: 0 });

	// Two documents: the workspace's own with a note and two pinned notes, and "Dev" with one note.
	const first = docOf(docIds.workspace(wsId));
	blk.first = note(first, "Deploy checklist");
	blk.pinned = note(first, "House rules", { pinned: true });
	blk.left = note(first, "Tone of voice", { pinned: true });
	blk.dev = note(docOf(docIds.sheet(wsId, devSheet)), "Thumbnail worker");
	settingsMap(docOf(docIds.sheet(wsId, devSheet))).set("docsVersion", 1);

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

	test("creating one adds a doc to the workspace, a record with a chat bound to it that is the doc's, and sends the question in the investigate mode with blocks of two tabs", async () => {
		const n = prompts.length;
		const res = await alex.post(`/v1/workspaces/${wsId}/investigations`, {
			question: QUESTION,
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
		expect(made).toMatchObject({ question: QUESTION, state: "running", name: "Investigate: Why are thumbnails regenerated on every deploy?", error: null, finishedAt: null, answer: null });
		expect(made.sheetId).toStartWith("sht_");
		expect(made.chatId).toStartWith("cht_");
		expect(made.docId).toStartWith("doc_");

		// The doc is the workspace's, in its own document: the question, then the sections to fill.
		expect(readDocs(docOf(docIds.workspace(wsId))).find((d) => d.id === made.docId)).toMatchObject({ title: "Investigate: Why are thumbnails regenerated on every deploy?", by: "Alex Kim" });
		expect(page(made.docId!)).toBe(`> ${QUESTION}\n\n## Answer\n\n## What it found\n\n## Open questions\n`);
		// It waited for the runner to write the doc's file before sending the question.
		expect(calls.some((c) => c.method === "fs.read" && c.params.path === `docs/${docFilePrefix(made.docId!)}-investigate-why-are-thumbnails-regenerated-on-every-deploy.md`)).toBe(true);

		// The record is a sheet of kind `investigation` with the doc; it holds no blocks: the repositories are on the row.
		const { sheets } = await json<{ sheets: Sheet[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
		const tab = sheets.find((s) => s.id === made.sheetId)!;
		expect(tab).toMatchObject({ kind: "investigation", investigation: { question: QUESTION, chatId: made.chatId, state: "running", blocksPosted: null, docId: made.docId } });
		expect(readBlocks(docOf(docIds.sheet(wsId, made.sheetId)))).toEqual([]);
		const [record] = await t.deps.db.select().from(canvasSheet).where(eq(canvasSheet.id, made.sheetId));
		expect(record!.repoIds).toEqual([repoId]);
		// The chat is bound to the record and is the doc's: listed with the doc's chats.
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!));
		expect(row).toMatchObject({ sheetId: made.sheetId, blockId: null, containerId: null, docId: made.docId });
		const listed = (await json<{ chats: { id: string; docId: string | null }[] }>(await alex.get(`/v1/workspaces/${wsId}/chats`))).chats;
		expect(listed.find((c) => c.id === made.chatId)).toMatchObject({ docId: made.docId });
		expect(await json<Chat>(await alex.get(`/v1/chats/${made.chatId}`))).toMatchObject({ sheetId: made.sheetId, blockId: null });

		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain(`The answer goes into a doc of its own, “Investigate: Why are thumbnails regenerated on every deploy?”, the file \`docs/${docFilePrefix(made.docId!)}-investigate-why-are-thumbnails-regenerated-on-every-deploy.md\``);
		expect(prompt).toContain("The repository to read: `repos/atlas`.");
		expect(prompt).toContain(`yard canvas create "<title>" --doc ${made.docId} --after "What it found"`);
		expect(prompt).toContain("Do not write notes into a `canvas/` folder");
		expect(prompt).not.toContain(`cd sheets/${made.sheetId}`);
		// Each block is read from its own tab's document.
		expect(prompt).toContain(`- NOTE “Deploy checklist” [block ${blk.first}] — canvas/${blk.first}.md, .yard/canvas/${blk.first}.json (on the tab “Canvas”)`);
		expect(prompt).toContain(`- NOTE “Thumbnail worker” [block ${blk.dev}] — sheets/${devSheet}/canvas/${blk.dev}.md, sheets/${devSheet}/.yard/canvas/${blk.dev}.json (on the tab “Dev”)`);
		// Nothing is inlined: the agent reads the files.
		expect(prompt).not.toContain("About Thumbnail worker.");
		// Pins are context as always, except the one the person took out.
		expect(prompt).toContain(`[block ${blk.pinned}]`);
		expect(prompt).not.toContain(`[block ${blk.left}]`);
		expect(prompt).not.toContain("Tone of voice");
		// The flow given as context: its name, steps and last failing run.
		const flowFile = `.yard/run/context/monitor/${flowId}.md`;
		expect(prompt).toContain(`- MONITOR “Thumbnail API” — ${flowFile}; yard flow show ${flowId}`);
		const written = calls.findLast((c) => c.method === "fs.write" && c.params.path === flowFile)?.params.content as string;
		expect(written).toContain("1. GET https://api.northport.dev/thumbs/health");
		expect(written).toContain("Last failed run");
		// Attachments go with the request; nothing of them is put in the library.
		expect(prompt).toContain("<attachments>\n- .yard/attachments/deploy-log.txt\n</attachments>");
		expect(prompt).toEndWith(`<message>\n${QUESTION}\n</message>`);
		const [asked] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, made.chatId!));
		expect(asked!.meta.context).toEqual(expect.arrayContaining([{ id: blk.first, type: "note", title: "Deploy checklist", sheetId: null }, { id: blk.dev, type: "note", title: "Thumbnail worker", sheetId: devSheet }]));
		expect(asked!.meta.excludedPins).toEqual([blk.left]);
	});

	test("the list gives the ones a person may see, newest first, with their state", async () => {
		const list = (await json<{ investigations: Investigation[] }>(await viewer.get(`/v1/workspaces/${wsId}/investigations`))).investigations;
		expect(list.map((i) => i.sheetId)).toEqual([made.sheetId]);
		expect(list[0]).toMatchObject({ state: "running", createdBy: { id: alex.id, name: "Alex Kim" } });
		expect((await outsider.get(`/v1/workspaces/${wsId}/investigations`)).status).toBe(404);
		// A restricted investigation is only listed for the people on its list (and workspace owners).
		await t.deps.db.update(canvasSheet).set({ access: "restricted" }).where(eq(canvasSheet.id, made.sheetId));
		expect((await json<{ investigations: Investigation[] }>(await viewer.get(`/v1/workspaces/${wsId}/investigations`))).investigations).toEqual([]);
		expect((await json<{ investigations: Investigation[] }>(await alex.get(`/v1/workspaces/${wsId}/investigations`))).investigations).toHaveLength(1);
		await t.deps.db.update(canvasSheet).set({ access: "workspace" }).where(eq(canvasSheet.id, made.sheetId));
	});

	test("the turn's end sets the state: finished when the doc's Answer has text, with the blocks of an embedded canvas, and everyone's tabs are told", async () => {
		// The agent wrote the answer into the doc, and made a canvas for its excerpts, embedded in the doc.
		const [canvas] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Deploy evidence", kind: "canvas", createdBy: alex.id }).returning();
		for (const title of ["Worker", "Deploy hook"]) note(docOf(docIds.sheet(wsId, canvas!.id)), title);
		write(made.docId!, `> ${QUESTION}\n\n## Answer\n\nThe deploy hook clears the **thumbnail cache** before the worker starts.\n\n## What it found\n\n- The hook: [[code:atlas/deploy/hook.ts#L4-L9]](clears the cache)\n\n[[canvas:${canvas!.id}]](Deploy evidence)\n\n## Open questions\n\n- [ ] Keep the cache across deploys?\n`);
		const told = published.length;
		await endTurn(made.chatId!);
		await until(async () => (await investigation(made.sheetId)).state !== "running", "the investigation to finish");
		const done = await investigation(made.sheetId);
		expect(done).toMatchObject({ state: "finished", error: null, blocksPosted: 2, answer: "The deploy hook clears the thumbnail cache before the worker starts." });
		expect(done.finishedAt).not.toBeNull();
		expect(published.slice(told).some((p) => p.name === "sheets.changed")).toBe(true);
	});

	test("a follow-up in the same chat runs in the same mode on the same doc and sets it running again; an error fails it", async () => {
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "Does the worker do the same?" })).status).toBe(200);
		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain("This message is a follow-up in the same investigation. Work in the same doc");
		// A follow-up reads the investigation's own doc: the pins of the other tabs were its starting input only.
		expect(prompt).not.toContain(`[block ${blk.pinned}]`);
		expect((await investigation(made.sheetId)).state).toBe("running");
		await endTurn(made.chatId!, 1);
		await until(async () => (await investigation(made.sheetId)).state !== "running", "the investigation to fail");
		expect(await investigation(made.sheetId)).toMatchObject({ state: "failed", error: "The agent exited with code 1." });
		// Its chat cannot be closed or cleared apart from its record.
		expect(await json<{ code: string }>(await alex.delete(`/v1/chats/${made.chatId}`))).toMatchObject({ code: "investigation_chat" });
	});

	test("going on makes a project (work, spec) with the doc and its canvas as context, or a prototype placed in the doc", async () => {
		const library = docOf(docIds.workspace(wsId));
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
		// The doc goes with it, and so do the blocks of the canvas embedded in it.
		expect(work.container.linkedItems).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "doc", id: made.docId })]));
		const canvas = (await t.deps.db.select().from(canvasSheet).where(eq(canvasSheet.kind, "canvas"))).find((c) => c.name === "Deploy evidence")!;
		const onCanvas = readBlocks(docOf(docIds.sheet(wsId, canvas.id))).map((b) => b.id);
		expect(work.container.links).toEqual(expect.arrayContaining(onCanvas));
		// The repository it read is checked out in the project.
		expect(work.container.repos.map((r) => r.slug)).toEqual(["atlas"]);
		// The card it was started from says a project was made.
		await until(async () => ((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.id, card!.id)))[0]!.meta.specsCreated ?? []).length === 1, "the card to be marked");
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.id, card!.id)))[0]!.meta.specsCreated).toEqual([{ index: 0, containerId: work.container.id }]);

		// The stand-in runner answers the first project's fetch with nothing: the repository is ready again for the next.
		await t.deps.db.update(workspaceRepo).set({ status: "ready" }).where(eq(workspaceRepo.repoId, repoId));
		const spec = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${made.sheetId}/continue`, { as: "spec" }));
		if (spec.kind !== "project") throw new Error(`expected a project: ${JSON.stringify(spec)}`);
		expect(spec.container.flow).toBe("spec");
		expect(spec.container.instructions).toStartWith(`Act on the investigation: ${QUESTION}`);

		const n = prompts.length;
		const proto = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${made.sheetId}/continue`, { as: "prototype", suggestion: "Show the cache state in the asset list" }));
		if (proto.kind !== "prototype") throw new Error("expected a prototype");
		// In the workspace's library, placed at the end of the doc.
		const block = readBlocks(library).find((b) => b.id === proto.blockId)!;
		expect(block).toMatchObject({ type: "prototype", title: "Show the cache state in the asset list", request: { what: "Show the cache state in the asset list" } });
		expect(page(made.docId!)).toEndWith(`[[block:${proto.blockId}]](Show the cache state in the asset list)\n`);
		const [own] = await t.deps.db.select().from(chat).where(eq(chat.id, proto.chatId));
		expect(own).toMatchObject({ blockId: proto.blockId, sheetId: null });
		await until(() => prompts.slice(n).some((p) => p.includes("Make a prototype: Show the cache state in the asset list")), "the prototype's first turn");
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

	test("one whose agent leaves the Answer empty fails and says so", async () => {
		const n = prompts.length;
		const empty = await json<Investigation>(await alex.post(`/v1/workspaces/${wsId}/investigations`, { question: "Is the upload limit enforced on the server?\nI could not find it." }));
		// Named from the question's first line; with no repository asked for and none pinned, none is read.
		expect(empty.name).toBe("Investigate: Is the upload limit enforced on the server?");
		expect(readDocs(docOf(docIds.workspace(wsId))).map((d) => d.id)).toContain(empty.docId!);
		const prompt = await nextPrompt(n);
		expect(prompt).toContain("No repository was named");
		// The agent wrote under What it found, but not the answer.
		write(empty.docId!, "> Is the upload limit enforced on the server?\n> I could not find it.\n\n## Answer\n\n<!-- to do -->\n\n## What it found\n\n- Nothing yet.\n\n## Open questions\n");
		await endTurn(empty.chatId!);
		await until(async () => (await investigation(empty.sheetId)).state !== "running", "the investigation to fail");
		expect(await investigation(empty.sheetId)).toMatchObject({ state: "failed", error: "No answer was written in the doc's Answer section.", blocksPosted: null, answer: null });
	}, 20_000);

	test("one from before, with no doc, still posts to its tab, is counted by its blocks, and builds its prototype in the library", async () => {
		const [old] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Old question", kind: "investigation", question: "Old question", state: "running", createdBy: alex.id }).returning();
		const row = await t.deps.chats.ensureSheet(wsId, old!.id, alex.id, "Old question");
		await t.deps.db.update(canvasSheet).set({ chatId: row.id }).where(eq(canvasSheet.id, old!.id));
		const tab = docOf(docIds.sheet(wsId, old!.id));
		addBlock(tab, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId, slug: "atlas", branch: "main", highlights: [] });
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${row.id}/messages`, { text: "And now?" })).status).toBe(200);
		const prompt = await nextPrompt(n);
		expect(prompt).toContain(`\`cd sheets/${old!.id}\` first`);
		expect(prompt).toContain("on the tab already, as a repository block: `repos/atlas`");
		for (const title of ["Answer", "What it found"]) note(tab, title);
		await endTurn(row.id);
		await until(async () => (await investigation(old!.id)).state !== "running", "the old investigation to finish");
		expect(await investigation(old!.id)).toMatchObject({ state: "finished", blocksPosted: 3, docId: null });
		// Its chat stays its tab's: not one of the workspace's chat tabs.
		expect((await json<{ chats: { id: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/chats`))).chats.map((c) => c.id)).not.toContain(row.id);

		// Build prototype: made in the workspace's prototype library, never on the old tab (a canvas now), with the tab's blocks as context.
		const posted = readBlocks(tab).length;
		const proto = await json<ContinueInvestigationResult>(await alex.post(`/v1/investigations/${old!.id}/continue`, { as: "prototype" }));
		if (proto.kind !== "prototype") throw new Error(`expected a prototype: ${JSON.stringify(proto)}`);
		expect(proto.sheetId).toBeNull();
		expect(readBlocks(tab)).toHaveLength(posted);
		expect(readBlocks(docOf(docIds.workspace(wsId))).find((b) => b.id === proto.blockId)).toMatchObject({ type: "prototype", title: "Old question" });
		const [own] = await t.deps.db.select().from(chat).where(eq(chat.id, proto.chatId));
		expect(own).toMatchObject({ blockId: proto.blockId, sheetId: null });
	}, 20_000);
});

describe("blocks of several tabs", () => {
	test("a chat message takes blocks of two tabs, each read from its own tab, and leaves out a pin that was removed", async () => {
		const { id: chatId } = await json<{ id: string }>(await alex.get(`/v1/workspaces/${wsId}/chat`));
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${chatId}/messages`, { text: "What do these two say about deploys?", contextBlockIds: [blk.first], blocks: [{ sheetId: devSheet, blockId: blk.dev }, { sheetId: "sht_nobodys", blockId: "blk_x" }], excludedPins: [blk.left] })).status).toBe(200);
		const prompt = await nextPrompt(n);
		expect(prompt).toStartWith("<!-- yard:mode=chat -->");
		expect(prompt).toContain(`- NOTE “Deploy checklist” [block ${blk.first}] — canvas/${blk.first}.md, .yard/canvas/${blk.first}.json`);
		expect(prompt).toContain(`- NOTE “Thumbnail worker” [block ${blk.dev}] — sheets/${devSheet}/canvas/${blk.dev}.md, sheets/${devSheet}/.yard/canvas/${blk.dev}.json (on the tab “Dev”)`);
		// A tab the sender may not open gives nothing of it, and says so.
		expect(prompt).toContain("- not given: blk_x [block blk_x] — on a tab the person who sent this may not open");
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
