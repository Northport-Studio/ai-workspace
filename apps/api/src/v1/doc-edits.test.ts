/** An agent's edit to a doc is a proposal: the doc does not change until someone accepts, and Undo puts it back. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds, pageFragment } from "@yard/shared/canvas";
import type { DocEdit } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { BoxCliOp } from "@yard/shared/protocol";
import * as Y from "yjs";
import { runner, workspace } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
let t: TestApp;
let alex: TestUser;
let outsider: TestUser;
let wsId: string;
let runnerId: string;
let docId: string;
let chatId: string;
const home = new Y.Doc();
const json = async <T>(res: Response) => (await res.json()) as T;
const text = () => fragmentToMarkdown(pageFragment(home, docId));

const propose = async (request: Record<string, unknown>) => {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	t.deps.chats.chatOfTurn = () => chatId;
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	return (new BoxCli(t.deps) as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse({ op: "docs.edit", doc: docId, ...request }) });
};

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	outsider = await t.signUp("otto@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.45.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	t.deps.links.isOnline = () => true;
	t.deps.links.capabilities = () => caps;
	docId = addDoc(home, { title: "Pricing" }).id;
	applyMarkdownToFragment(pageFragment(home, docId), "# Pricing\n\nTen euros a month.\n", "test");
	const rooms = t.deps.rooms as unknown as { read: unknown; edit: unknown };
	rooms.read = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
	rooms.edit = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
	chatId = (await t.deps.chats.create(wsId, null, alex.id, { docId })).id;
	void docIds;
}, 60_000);
afterAll(() => t.close());

describe("doc edits", () => {
	test("proposed, the doc is as it was; accepted, it changes; undone, it is back", async () => {
		const made = await propose({ before: "Ten euros", after: "Twelve euros" });
		expect(made.state).toBe("proposed");
		expect(text()).toContain("Ten euros");
		const { edits } = await json<{ edits: DocEdit[] }>(await alex.get(`/v1/workspaces/${wsId}/doc-edits?doc=${docId}&state=proposed`));
		expect(edits.map((e) => e.id)).toEqual([made.edit]);
		expect((await json<DocEdit>(await alex.post(`/v1/doc-edits/${made.edit}/accept`))).state).toBe("accepted");
		expect(text()).toContain("Twelve euros");
		expect((await alex.post(`/v1/doc-edits/${made.edit}/accept`)).status).toBe(409);
		expect((await json<DocEdit>(await alex.post(`/v1/doc-edits/${made.edit}/undo`))).state).toBe("undone");
		expect(text()).toContain("Ten euros");
	});

	test("declining leaves the doc alone; text the doc no longer says is refused, and overwrites nothing", async () => {
		const made = await propose({ before: "Ten euros", after: "Nine euros" });
		await alex.post(`/v1/doc-edits/${made.edit}/undo`);
		expect(text()).toContain("Ten euros");
		await expect(propose({ before: "not there", after: "x" })).rejects.toMatchObject({ code: "text_not_found" });
		const stale = await propose({ before: "Ten euros", after: "Eight euros" });
		applyMarkdownToFragment(pageFragment(home, docId), "# Pricing\n\nFree.\n", "test");
		expect((await alex.post(`/v1/doc-edits/${stale.edit}/accept`)).status).toBe(409);
		expect(text()).toContain("Free.");
	});

	test("with no before it is added at the end; another organization's caller gets 404", async () => {
		const made = await propose({ before: "", after: "## Later\n\nMore." });
		expect((await outsider.post(`/v1/doc-edits/${made.edit}/accept`)).status).toBe(404);
		expect((await outsider.get(`/v1/workspaces/${wsId}/doc-edits`)).status).toBe(404);
		await alex.post(`/v1/doc-edits/${made.edit}/accept`);
		expect(text()).toContain("More.");
	});
});
