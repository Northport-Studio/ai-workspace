/** Every agent run is a chat: attached to items and automations, listed for Runs, and an automation's empty draft with the chat that builds it. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentChatList, AutomationList, Chat, DraftAutomationResult, Item } from "@yard/shared/contract";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import { automation, chat, objectLink, workspace } from "../db/schema/index.ts";
import { indexDiskFlows } from "../lib/automations/disk.ts";
import { slugOfAsk, startDraftWatch } from "../lib/automations/draft.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps = { os: "linux", arch: "x64", hostname: "box", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric", features: ["objects@1"] } as unknown as RunnerCapabilities;
const FLOW = `schema: yard/flow@1
name: evening-weather-discord
title: Tomorrow's weather on Discord
triggers:
  - type: schedule
    cron: "0 20 * * *"
steps:
  - id: post
    name: Post
    type: script
    run: python3 scripts/post.py
    secrets: [DISCORD_WEBHOOK_URL]
`;

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let ws: string;
let other: string;
let runnerId: string;
/** What the computer has as the draft's flow.yaml; null: not written yet. */
let onDisk: string | null = null;
const prompts: string[] = [];

const json = async <T>(res: Response | Promise<Response>): Promise<T> => (await (await res).json()) as T;
const chatOf = (id: string) => json<Chat>(alex.get(`/v1/chats/${id}`));
const listed = async (query = "", who = alex) => (await json<AgentChatList>(who.get(`/v1/orgs/${orgId}/agent-chats?project=${ws}${query}`))).chats;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
const idle = (id: string) => until(async () => !["running"].includes((await chatOf(id)).status) && !(await chatOf(id)).queue.length, "the turn to end");
async function newChat(text: string): Promise<string> {
	const { id } = await json<Chat>(alex.post(`/v1/workspaces/${ws}/chats`, {}));
	expect((await alex.post(`/v1/chats/${id}/messages`, { text })).status).toBe(200);
	await idle(id);
	return id;
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, alex, { runnerId, slug: "shed", name: "Shed", key: "SHED" });
	other = await t.addWorkspace(orgId, alex, { runnerId, slug: "barn", name: "Barn", key: "BARN" });
	await t.deps.db.update(workspace).set({ status: "ready" }).where(eq(workspace.orgId, orgId));
	const { links, agents, rooms } = t.deps;
	links.isOnline = () => true;
	links.version = () => "0.79.0";
	links.capabilities = () => caps;
	links.call = (async (_r: string, method: string, params: { path?: string }) => {
		if (method === "objects.read" && params.path === "flow.yaml") {
			if (onDisk === null) throw Object.assign(new Error("no such file"), { code: "not_found" });
			return { encoding: "utf8", content: onDisk };
		}
		return { ok: true };
	}) as never;
	links.openStream = (async (_r: string, _m: string, params: { prompt?: string }) => {
		if (params.prompt) prompts.push(params.prompt);
		return { sid: "s1", runnerId, write() {}, close() {}, onData: (on: (event: unknown) => void) => queueMicrotask(() => on({ type: "done", code: 0 })), onEnd() {} };
	}) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	agents.turnSecrets = (async () => ({})) as never;
	const docs = new Map<string, Y.Doc>();
	rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!)) as never;
	rooms.edit = (async (id: string, _r: string, edit: (doc: Y.Doc) => unknown) => edit(docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!)) as never;
	rooms.drop = () => {};
	startDraftWatch(t.deps);
}, 60_000);
afterAll(() => t.close());

describe("a chat and what it works on", () => {
	test("a question attaches to nothing and is only its owner's; made into an item, both show it", async () => {
		const id = await newChat("How does the sweeper decide what to keep?");
		expect((await chatOf(id)).attached).toEqual([]);
		expect((await listed()).map((c) => c.id)).toContain(id);
		expect((await listed("", hannah)).map((c) => c.id)).not.toContain(id);

		const made = await json<Chat>(alex.post(`/v1/chats/${id}/item`, { title: "Keep the newest three" }));
		expect(made.attached).toMatchObject([{ kind: "item", key: "SHED-1", title: "Keep the newest three" }]);
		expect(made.messages.at(-1)).toMatchObject({ role: "system", attached: { verb: "made", key: "SHED-1" } });
		const found = await json<{ item: Item }>(alex.get(`/v1/orgs/${orgId}/items/SHED-1`));
		expect(JSON.stringify(found.item)).toContain("How does the sweeper decide what to keep?");
		expect(JSON.stringify(found.item)).toContain(`"assigneeUserId":"${alex.id}"`);
		expect((await listed("&item=SHED-1", hannah)).map((c) => [c.id, c.mine, c.owner?.name])).toEqual([[id, false, "Alex Kim"]]);

		// Again: still attached once, with nothing more said.
		const again = await json<Chat>(alex.post(`/v1/chats/${id}/attach`, { item: "SHED-1" }));
		expect(again.messages.length).toBe(made.messages.length);
		const off = await json<Chat>(alex.delete(`/v1/chats/${id}/attach/${made.attached[0]!.objectId}`));
		expect(off.attached).toEqual([]);
		expect(await listed("&item=SHED-1")).toEqual([]);
	});

	test("only its owner attaches it, and only to things of its own project", async () => {
		const id = await newChat("Mine");
		expect((await hannah.post(`/v1/chats/${id}/attach`, { item: "SHED-1" })).status).toBe(409);
		const barn = await json<Item>(alex.post(`/v1/projects/${other}/items`, { title: "Elsewhere" }));
		expect((await alex.post(`/v1/chats/${id}/attach`, { item: barn.id })).status).toBe(404);
		expect((await alex.post(`/v1/chats/${id}/attach`, {})).status).toBe(400);
		const stranger = await t.signUp("x@else.dev");
		expect((await stranger.get(`/v1/orgs/${orgId}/agent-chats`)).status).toBe(404);
		expect((await stranger.post(`/v1/chats/${id}/attach`, { item: "SHED-1" })).status).toBe(404);
	});
});

describe("an automation asked for in a sentence", () => {
	test("is in the list as an empty draft at once, cannot be turned on, and fills in from the file when the turn ends", async () => {
		const made = await json<DraftAutomationResult>(alex.post(`/v1/projects/${ws}/automations/draft`, { prompt: "every evening send me the weather in Discord" }));
		const [empty] = (await json<AutomationList>(alex.get(`/v1/projects/${ws}/automations`))).automations;
		expect(empty).toMatchObject({ id: made.automationId, slug: "evening-weather-discord", draft: true, enabled: false });
		expect((await alex.post(`/v1/automations/${made.automationId}/enabled`, { enabled: true })).status).toBe(409);
		await idle(made.chatId);
		const c = await chatOf(made.chatId);
		expect(c.attached).toMatchObject([{ kind: "automation", id: made.automationId, state: "draft" }]);
		expect(c.messages[0]).toMatchObject({ attached: { verb: "made" } });
		expect(c.messages.find((m) => m.role === "user")?.text).toBe("every evening send me the weather in Discord");
		expect(prompts.at(-1)).toContain("~/workspace/.yard/automations/evening-weather-discord.flow/");

		onDisk = FLOW;
		expect((await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "Go on" })).status).toBe(200);
		await idle(made.chatId);
		const row = async () => (await t.deps.db.select().from(automation).where(eq(automation.objectId, made.automationId)))[0]!;
		await until(async () => (await row()).bundleState === "written", "the draft to follow its file");
		expect(await row()).toMatchObject({ draft: true, enabled: false, spec: { title: "Tomorrow's weather on Discord" } });
		expect((await listed(`&automation=${made.automationId}`)).map((x) => x.id)).toEqual([made.chatId]);
		onDisk = null;
	});

	test("an empty draft stays when the computer lists folders without it", async () => {
		const made = await json<DraftAutomationResult>(alex.post(`/v1/projects/${ws}/automations/draft`, { prompt: "Post the build numbers" }));
		await indexDiskFlows(t.deps, ws, []);
		const list = (await json<AutomationList>(alex.get(`/v1/projects/${ws}/automations`))).automations;
		expect(list.map((a) => a.id)).toContain(made.automationId);
	});

	test("names its folder by what was asked", () => {
		expect(slugOfAsk("I want an automation that sends the Berlin weather")).toBe("sends-berlin-weather");
		expect(slugOfAsk("…")).toBe("automation");
		expect(slugOfAsk("7 day report")).toBe("auto-7-day-report");
	});
});

describe("yard item create|attach and yard automation create", () => {
	test("make the thing and attach the turn's chat; a viewer makes nothing", async () => {
		const id = await newChat("Let us plan");
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, id));
		const chatOfTurn = t.deps.chats.chatOfTurn.bind(t.deps.chats);
		t.deps.chats.chatOfTurn = (turn: string) => (turn === "turn-x" ? row!.id : chatOfTurn(turn));
		const cli = new BoxCli(t.deps);
		const call = (request: Record<string, unknown>, who = alex) => {
			const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: ws, container: null, kind: "turn", ref: "turn-x", ttlMs: 60_000 });
			// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
			return (cli as any).run(runnerId, { workspaceId: ws, container: null, session, request: BoxCliOp.parse(request) });
		};
		const item = await call({ op: "item.create", title: "Plan it", markdown: "# Goal" });
		expect(item).toMatchObject({ title: "Plan it", description: "# Goal", attached: true });
		const flow = await call({ op: "automation.create", title: "Nightly sweep" });
		expect(flow).toMatchObject({ slug: "nightly-sweep", path: ".yard/automations/nightly-sweep.flow" });
		expect(flow.instructions).toContain("schema: yard/flow@1");
		await call({ op: "item.attach", item: "SHED-1" });
		expect((await chatOf(id)).attached.map((a) => a.title)).toEqual(["Plan it", "Nightly sweep", "Keep the newest three"]);
		const { research: made } = await call({ op: "research.new", title: "Roof felt", category: "Materials/Roofing", markdown: "# Roof felt\n\nIt lasts ten years.", summary: "Ten years." });
		await call({ op: "research.update", ref: made.id, markdown: "# Roof felt\n\nIt lasts twelve years." });
		expect((await chatOf(id)).attached.slice(3)).toEqual([expect.objectContaining({ kind: "research", title: "Roof felt", state: "Materials/Roofing", key: null })]);
		expect((await t.deps.db.select().from(objectLink).where(and(eq(objectLink.relation, "attached"), eq(objectLink.createdBy, alex.id)))).length).toBeGreaterThanOrEqual(3);

		expect((await alex.put(`/v1/workspaces/${ws}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
		await expect(call({ op: "item.create", title: "No" }, hannah)).rejects.toMatchObject({ code: "forbidden" });
		await expect(call({ op: "automation.create", title: "No" }, hannah)).rejects.toMatchObject({ code: "forbidden" });
	});
});
