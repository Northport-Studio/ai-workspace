/**
 * Agents' edits to docs: applied at once when asked for (the doc's own chat, or the doc named), proposed otherwise or
 * when the workspace or the doc says to ask first. Edits of one turn keep their order; text is matched as the agent
 * reads it in the doc's file.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { addBlock, addDoc, pageFragment, setDocAgentEdits } from "@yard/shared/canvas";
import type { DocEdit } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { BoxCliOp } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { docEdit, runner, workspace } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { editMode, namesDoc, normaliseEditText } from "../lib/doc-edits.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
let t: TestApp;
let alex: TestUser;
let outsider: TestUser;
let wsId: string;
let runnerId: string;
/** "Pricing", and the chats of it and of another doc ("Notes"). */
let docId: string;
let pricingChat: string;
let notesChat: string;
let turn = 0;
const home = new Y.Doc();
const json = async <T>(res: Response) => (await res.json()) as T;
const text = () => fragmentToMarkdown(pageFragment(home, docId));
const reset = (markdown: string) => applyMarkdownToFragment(pageFragment(home, docId), markdown, "test");

type Made = { edit: string; doc: string; state: string; mode: string };
/** `yard doc edit` from a turn of a chat: a new turn unless `turnRef` is given. */
const edit = async (chatId: string, request: Record<string, unknown>, turnRef = `turn-${++turn}`): Promise<Made> => {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: turnRef, ttlMs: 60_000 });
	t.deps.chats.chatOfTurn = () => chatId;
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	return (new BoxCli(t.deps) as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse({ op: "docs.edit", doc: docId, ...request }) });
};
const asks = (on: boolean) => t.deps.db.update(workspace).set({ askBeforeAgentDocEdits: on }).where(eq(workspace.id, wsId));

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	outsider = await t.signUp("otto@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	t.deps.links.isOnline = () => true;
	t.deps.links.capabilities = () => caps;
	docId = addDoc(home, { title: "Pricing" }).id;
	const notesId = addDoc(home, { title: "Notes" }).id;
	const rooms = t.deps.rooms as unknown as { read: unknown; edit: unknown };
	rooms.read = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
	rooms.edit = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
	const pricing = await t.deps.chats.create(wsId, null, alex.id, { docId });
	pricingChat = pricing.id;
	// An empty chat is taken for the next doc: this one is not empty.
	await t.deps.chats.post(pricing, { role: "user", userId: alex.id, text: "Work on this doc" });
	notesChat = (await t.deps.chats.create(wsId, null, alex.id, { docId: notesId })).id;
}, 60_000);
afterAll(() => t.close());
beforeEach(async () => {
	reset("Ten euros a month.\n");
	await asks(false);
	setDocAgentEdits(home, docId, null);
});

describe("direct or proposed", () => {
	test("the decision", () => {
		const base = { docSetting: undefined, workspaceAsks: false, fromDocChat: false, named: false } as const;
		expect(editMode({ ...base, fromDocChat: true })).toBe("direct");
		expect(editMode({ ...base, named: true })).toBe("direct");
		expect(editMode(base)).toBe("proposed");
		expect(editMode({ ...base, fromDocChat: true, workspaceAsks: true })).toBe("proposed");
		expect(editMode({ ...base, fromDocChat: true, docSetting: "ask" })).toBe("proposed");
		expect(editMode({ ...base, fromDocChat: true, workspaceAsks: true, docSetting: "direct" })).toBe("direct");
		expect(editMode({ ...base, workspaceAsks: true, docSetting: "direct" })).toBe("proposed");
	});

	test("a message names a doc by reference, as context, or by its title as a word", () => {
		expect(namesDoc({ text: "Update [[doc:doc_abc123]](Pricing) please" }, "doc_abc123", "Pricing")).toBe(true);
		expect(namesDoc({ text: "Do it", meta: { contextDocs: [{ docId: "doc_abc123" }] } }, "doc_abc123", "Pricing")).toBe(true);
		expect(namesDoc({ text: "Add a row to the pricing doc" }, "doc_abc123", "Pricing")).toBe(true);
		expect(namesDoc({ text: "Repricing is next" }, "doc_abc123", "Pricing")).toBe(false);
		expect(namesDoc(null, "doc_abc123", "Pricing")).toBe(false);
	});

	test("from the doc's own chat the doc changes at once; Undo puts it back", async () => {
		const made = await edit(pricingChat, { before: "Ten euros", after: "Twelve euros" });
		expect(made).toMatchObject({ state: "applied", mode: "direct" });
		expect(text()).toContain("Twelve euros");
		const { edits } = await json<{ edits: DocEdit[] }>(await alex.get(`/v1/workspaces/${wsId}/doc-edits?doc=${docId}&state=applied`));
		expect(edits[0]).toMatchObject({ id: made.edit, mode: "direct", userId: alex.id, userName: "Alex Kim" });
		expect((await alex.post(`/v1/doc-edits/${made.edit}/accept`)).status).toBe(409);
		expect((await json<DocEdit>(await alex.post(`/v1/doc-edits/${made.edit}/undo`))).state).toBe("undone");
		expect(text()).toContain("Ten euros");
	});

	test("Undo of an applied edit the doc no longer says is refused, and changes nothing", async () => {
		const made = await edit(pricingChat, { before: "Ten euros", after: "Twelve euros" });
		reset("Free.\n");
		const res = await alex.post(`/v1/doc-edits/${made.edit}/undo`);
		expect(res.status).toBe(409);
		expect((await json<{ code: string }>(res)).code).toBe("text_not_found");
		expect(text()).toBe("Free.\n");
	});

	test("an edit to a doc nobody asked about is proposed: the doc is as it was until Accept", async () => {
		const made = await edit(notesChat, { before: "Ten euros", after: "Twelve euros" });
		expect(made).toMatchObject({ state: "proposed", mode: "proposed" });
		expect(text()).toContain("Ten euros");
		expect((await json<DocEdit>(await alex.post(`/v1/doc-edits/${made.edit}/accept`))).state).toBe("accepted");
		expect(text()).toContain("Twelve euros");
		expect((await json<DocEdit>(await alex.post(`/v1/doc-edits/${made.edit}/undo`))).state).toBe("undone");
		expect(text()).toContain("Ten euros");
	});

	test("named in the message that started the turn, another doc's edit is applied", async () => {
		const chat = (await t.deps.chats.byId(notesChat))!;
		await t.deps.chats.post(chat, { role: "user", userId: alex.id, text: "Put twelve euros in Pricing" });
		expect((await edit(notesChat, { before: "Ten euros", after: "Twelve euros" })).mode).toBe("direct");
		await t.deps.chats.post(chat, { role: "user", userId: alex.id, text: "Something else" });
	});

	test("the workspace asking first makes every edit a proposal; a doc set to apply directly overrides it, and one set to ask overrides the default", async () => {
		await asks(true);
		expect((await edit(pricingChat, { before: "Ten euros", after: "Nine euros" })).mode).toBe("proposed");
		setDocAgentEdits(home, docId, "direct");
		expect((await edit(pricingChat, { before: "Ten euros", after: "Nine euros" })).mode).toBe("direct");
		await asks(false);
		reset("Ten euros a month.\n");
		setDocAgentEdits(home, docId, "ask");
		expect((await edit(pricingChat, { before: "Ten euros", after: "Eight euros" })).mode).toBe("proposed");
		setDocAgentEdits(home, docId, null);
		expect((await edit(pricingChat, { before: "Ten euros", after: "Eight euros" })).mode).toBe("direct");
	});

	test("the workspace setting is off by default and changed with the crew settings", async () => {
		await t.deps.db.update(workspace).set({ askBeforeAgentDocEdits: false }).where(eq(workspace.id, wsId));
		const crew = await json<{ settings: { askBeforeAgentDocEdits: boolean } }>(await alex.get(`/v1/workspaces/${wsId}/crew`));
		expect(crew.settings.askBeforeAgentDocEdits).toBe(false);
		const next = await json<{ settings: { askBeforeAgentDocEdits: boolean } }>(await alex.patch(`/v1/workspaces/${wsId}/crew`, { askBeforeAgentDocEdits: true }));
		expect(next.settings.askBeforeAgentDocEdits).toBe(true);
	});
});

describe("order", () => {
	test("three sections proposed in one turn land in that order however they are accepted", async () => {
		const ref = `turn-${++turn}`;
		const a = await edit(notesChat, { before: "", after: "## Research" }, ref);
		const b = await edit(notesChat, { before: "", after: "## Repo audit" }, ref);
		const c = await edit(notesChat, { before: "", after: "## Concepts and sources" }, ref);
		const { edits } = await json<{ edits: DocEdit[] }>(await alex.get(`/v1/workspaces/${wsId}/doc-edits?chat=${notesChat}&state=proposed`));
		const batch = edits.filter((e) => [a.edit, b.edit, c.edit].includes(e.id));
		expect(new Set(batch.map((e) => e.batchId)).size).toBe(1);
		expect(batch.sort((x, y) => x.position - y.position).map((e) => e.id)).toEqual([a.edit, b.edit, c.edit]);
		for (const id of [c.edit, a.edit, b.edit]) expect((await alex.post(`/v1/doc-edits/${id}/accept`)).status).toBe(200);
		const page = text();
		expect(page.indexOf("Research")).toBeLessThan(page.indexOf("Repo audit"));
		expect(page.indexOf("Repo audit")).toBeLessThan(page.indexOf("Concepts and sources"));
		expect(page.indexOf("Ten euros")).toBeLessThan(page.indexOf("Research"));
	});

	test("Accept all applies a batch in order, all or none", async () => {
		const ref = `turn-${++turn}`;
		await edit(notesChat, { before: "", after: "## One" }, ref);
		await edit(notesChat, { before: "Ten euros", after: "Eleven euros" }, ref);
		const last = await edit(notesChat, { before: "", after: "## Two" }, ref);
		const [row] = await t.deps.db.select().from(docEdit).where(eq(docEdit.id, last.edit));
		const batch = encodeURIComponent(row!.batchId);

		// One of them no longer fits: nothing is applied.
		reset("Twenty euros a month.\n");
		expect((await alex.post(`/v1/workspaces/${wsId}/doc-edit-batches/${batch}/accept`)).status).toBe(409);
		expect(text()).toBe("Twenty euros a month.\n");

		reset("Ten euros a month.\n");
		const { edits } = await json<{ edits: DocEdit[] }>(await alex.post(`/v1/workspaces/${wsId}/doc-edit-batches/${batch}/accept`));
		expect(edits.map((e) => e.state)).toEqual(["accepted", "accepted", "accepted"]);
		const page = text();
		expect(page).toContain("Eleven euros");
		expect(page.indexOf("One")).toBeLessThan(page.indexOf("Two"));
		expect((await outsider.post(`/v1/workspaces/${wsId}/doc-edit-batches/${batch}/accept`)).status).toBe(404);
	});

	test("appends applied in one turn land each after the previous one, even with text after them", async () => {
		reset("Intro.\n\n## Appendix\n\nLast.\n");
		const ref = `turn-${++turn}`;
		await edit(pricingChat, { before: "", after: "## A" }, ref);
		// Someone adds text at the end between the two.
		applyMarkdownToFragment(pageFragment(home, docId), `${text().trimEnd()}\n\nWritten by hand.\n`, "test");
		await edit(pricingChat, { before: "", after: "## B" }, ref);
		const page = text();
		expect(page.indexOf("## A")).toBeLessThan(page.indexOf("## B"));
		expect(page.indexOf("## B")).toBeLessThan(page.indexOf("Written by hand."));
	});
});

describe("matching what the agent read", () => {
	test("the whole file, title line and labelled embed included, matches and replaces the page", async () => {
		const block = addBlock(home, { type: "note", title: "Plans", x: 0, y: 0 } as never);
		reset(`Ten euros a month.\n\n[[block:${block.id}]]()\n`);
		const file = `# Pricing\n\n${text().replace(`[[block:${block.id}]]()`, `[[block:${block.id}]](${"Plans"})`)}`;
		const made = await edit(pricingChat, { before: file, after: `# Pricing\n\nTwelve euros a month.\n\n[[block:${block.id}]](Plans)\n` });
		expect(made.state).toBe("applied");
		expect(text()).toContain("Twelve euros a month.");
		expect(text()).not.toContain("# Pricing");
		expect(text()).toContain(`[[block:${block.id}]]`);
	});

	test("CRLF line endings match LF; a miss names the first line that is not in the doc", async () => {
		reset("Ten euros a month.\n\nBilled yearly.\n");
		expect((await edit(pricingChat, { before: "Ten euros a month.\r\n\r\nBilled yearly.\r\n", after: "Monthly.\r\n" })).state).toBe("applied");
		expect(text()).toBe("Monthly.\n");
		await expect(edit(pricingChat, { before: "Monthly.\nNot here at all\n", after: "x" })).rejects.toMatchObject({ code: "text_not_found", message: expect.stringContaining("Not here at all") });
		expect(normaliseEditText("# Pricing\r\n\r\nBody", "Pricing")).toBe("Body");
		expect(normaliseEditText("# Other\n\nBody", "Pricing")).toBe("# Other\n\nBody");
	});

	test("another organization's caller gets 404", async () => {
		const made = await edit(notesChat, { before: "", after: "## Later\n\nMore." });
		expect((await outsider.post(`/v1/doc-edits/${made.edit}/accept`)).status).toBe(404);
		expect((await outsider.get(`/v1/workspaces/${wsId}/doc-edits`)).status).toBe(404);
	});

	test("a row from before batches still lists and undoes", async () => {
		reset("Twelve euros.\n");
		const [old] = await t.deps.db.insert(docEdit).values({ workspaceId: wsId, docId, chatId: notesChat, batchId: "", before: "Ten euros", after: "Twelve euros", state: "accepted" }).returning();
		const { edits } = await json<{ edits: DocEdit[] }>(await alex.get(`/v1/workspaces/${wsId}/doc-edits?doc=${docId}&state=accepted`));
		expect(edits.find((e) => e.id === old!.id)).toMatchObject({ batchId: old!.id, mode: "proposed", chatMessageId: null });
		expect((await alex.post(`/v1/doc-edits/${old!.id}/undo`)).status).toBe(200);
		expect(text()).toContain("Ten euros.");
	});
});
