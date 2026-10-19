/**
 * Goals, against a stand-in runner: setting one makes goal.md on the board (the sentence and a section per area with an
 * empty Decisions block), the goal's chat (a block chat whose block is the goal) and sends the sentence as its first
 * turn. The goal reads goal.md's Decisions blocks, sums agent time and cost, records plan changes and agent-added
 * sections that can be undone, pauses and resumes, and is hidden from other organizations.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, pageFragment, readDocs } from "@yard/shared/canvas";
import type { Goal } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentUsage, chat, goal, goalStage, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const STATEMENT = "Build my own Discord: servers, text channels and voice rooms for my gaming group of about 40 people first.";

let t: TestApp;
let alex: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;
let orgId: string;
let repoId: string;
let made: Goal;
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
const prompts: string[] = [];
const ends: ((info: { code?: number }) => void)[] = [];
const published: { name: string; payload: unknown }[] = [];

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
const page = (docId: string) => fragmentToMarkdown(pageFragment(docOf(docIds.workspace(wsId)), docId));
const write = (docId: string, markdown: string) => {
	const doc = docOf(docIds.workspace(wsId));
	doc.transact(() => applyMarkdownToFragment(pageFragment(doc, docId), markdown, "file"));
};
const get = async () => json<Goal>(await alex.get(`/v1/goals/${made.id}`));

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "viewer@northport.dev", role: "member" }));
	viewer = await t.signUp("viewer@northport.dev", "Vera Viewer");
	await viewer.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	outsider = await t.signUp("outsider@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });

	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.24.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "useyard", name: "useyard.app", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: viewer.id, role: "viewer" });
	const [rp] = await db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });

	links.isOnline = () => true;
	links.version = () => "0.24.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		prompts.push(params.prompt);
		return { sid: `s${prompts.length}`, runnerId: r!.id, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void ends.push((info) => listener({ type: "done", code: info.code ?? 0 })), onEnd() {} };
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

describe("a goal", () => {
	test("a viewer cannot set one, and a member of another organization does not find the workspace", async () => {
		expect((await viewer.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT })).status).toBe(403);
		expect((await outsider.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT })).status).toBe(404);
		expect((await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT, repos: [{ repoId: "rpo_nope" }] })).status).toBe(404);
		expect(await t.deps.db.select().from(goal)).toHaveLength(0);
	});

	test("setting one makes goal.md, a block chat of the goal, and sends the sentence", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT, autonomy: "ask", repos: [{ repoId, branch: "main" }] });
		expect(res.status).toBe(200);
		made = await json<Goal>(res);
		expect(made).toMatchObject({ title: "Build my own Discord", slug: "build-my-own-discord", autonomy: "ask", phase: "decisions", state: "running", repos: [{ repoId, slug: "hearth", branch: "main" }] });
		expect(made.alwaysAsk.map((a) => a.kind)).toEqual(["apps", "secrets", "delete-data", "spend"]);
		expect(made.id).toStartWith("gol_");
		const board = docOf(docIds.workspace(wsId));
		expect(readDocs(board).find((d) => d.id === made.docId)).toMatchObject({ title: "Build my own Discord: goal", by: "Alex Kim" });
		const md = page(made.docId!);
		expect(md).toStartWith(`> ${STATEMENT}\n\n## Product and scope\n\n\`\`\`decisions\n\`\`\``);
		expect(md).toContain("## Limits");
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!));
		expect(row).toMatchObject({ blockId: made.id, sheetId: null, containerId: null });
		await until(() => prompts.length > 0, "the first turn");
		expect(prompts[0]).toStartWith("<!-- yard:mode=goal -->");
		expect(prompts[0]).toContain(STATEMENT);
		expect(prompts[0]).toContain("This chat is the agent of the goal “Build my own Discord” (`build-my-own-discord`).");
		expect(prompts[0]).toContain("goal.md is the doc “Build my own Discord: goal”, the file `docs/build-my-own-discord-goal.md`.");
		expect(prompts[0]).toContain("Autonomy: **Ask me**.");
		expect(prompts[0]).toContain("It builds in `repos/hearth` (branch main).");
		expect(prompts[0]).toContain("This is the goal's first turn.");
		expect(published.some((p) => p.name === "goals.changed")).toBe(true);
		ends.at(-1)!({ code: 0 });
		await until(async () => (await get()).state !== "running" || (await json<{ status: string }>(await alex.get(`/v1/chats/${made.chatId}`))).status === "idle", "the turn to end");
	});

	test("goal.md's Decisions blocks are counted, with readiness and a confidence word", async () => {
		write(made.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers, year one | Under 1,000, 50 at once | you |\nMessages | About 20,000 a day | assumed | From 40 active people\nGrow to | 100k users without a rewrite | open | Asked in the chat\nKubernetes | No, not below 10k concurrent | limit | Cost limit\n\`\`\`\n`);
		const got = await get();
		expect(got.decisions).toMatchObject({ total: 4, decided: 2, open: 1, limits: 1, confidence: "Fair" });
		expect(got.decisions!.assumed).toEqual([{ section: "Scale", key: "Messages", value: "About 20,000 a day", state: "assumed", why: "From 40 active people" }]);
		expect(got.decisions!.readiness).toBeCloseTo(2 / 3);
	});

	test("agent time and cost are summed over the goal's chat", async () => {
		const before = (await get()).usage;
		await t.deps.db.insert(agentUsage).values([
			{ orgId, workspaceId: wsId, chatId: made.chatId!, provider: "fake", accountKind: "signin", durationMs: 3_600_000, costUsd: 12.5, ok: "ok" },
			{ orgId, workspaceId: wsId, chatId: made.chatId!, provider: "fake", accountKind: "signin", durationMs: 1_800_000, costUsd: 3.25, ok: "ok" },
			{ orgId, workspaceId: wsId, chatId: "cht_other", provider: "fake", accountKind: "signin", durationMs: 99, costUsd: 99, ok: "ok" },
		]);
		expect((await get()).usage).toEqual({ agentMs: before.agentMs + 5_400_000, costUsd: before.costUsd + 15.75, turns: before.turns + 2 });
	});

	test("a plan change is recorded with its diff, and Undo puts the plan before it back", async () => {
		const goals = t.deps.chats.goals;
		const row = await goals.row(made.id);
		await goals.setPlan(row, { stages: [{ title: "Foundation", criteria: ["Sign in with email links"] }, { title: "Text chat", criteria: ["Message list with infinite scroll"] }] });
		const change = await goals.setPlan(row, { stages: [{ title: "Foundation", criteria: ["Sign in with email links"] }, { title: "Text chat", criteria: ["Message list with infinite scroll", "Threads beside a channel"] }], summary: "Threads like Slack's" }, { note: "Added from your note" });
		expect(change!.diff).toEqual([{ op: "+", text: "Stage 2: Text chat: Threads beside a channel" }]);
		let got = await get();
		expect(got.stages.map((s) => s.title)).toEqual(["Foundation", "Text chat"]);
		expect(got.stages[1]!.criteria[1]).toMatchObject({ text: "Threads beside a channel", note: "Added from your note" });
		expect(got.criteria).toEqual({ met: 0, total: 3 });
		const undone = await alex.post(`/v1/goals/${made.id}/changes/${change!.id}/undo`, {});
		expect(undone.status).toBe(200);
		got = await json<Goal>(undone);
		expect(got.stages[1]!.criteria.map((c) => c.text)).toEqual(["Message list with infinite scroll"]);
		expect(got.changes.find((c) => c.id === change!.id)!.undoneAt).not.toBeNull();
	});

	test("a section the agent added is taken out of goal.md by Undo", async () => {
		write(made.docId!, `${page(made.docId!)}\n## Moderation\n\nWho can remove what.\n\n\`\`\`decisions\nRoles | Owner, moderator, member | recommended | Discord-style\n\`\`\`\n`);
		const change = await t.deps.chats.goals.addedSection(await t.deps.chats.goals.row(made.id), "Moderation", null);
		expect((await get()).changes[0]).toMatchObject({ kind: "section", heading: "Moderation", undoneAt: null });
		expect((await alex.post(`/v1/goals/${made.id}/changes/${change.id}/undo`, {})).status).toBe(200);
		expect(page(made.docId!)).not.toContain("Moderation");
		expect(page(made.docId!)).toContain("## Scale");
	});

	test("Ask me and Autopilot persist, pause and resume, and close", async () => {
		expect((await viewer.patch(`/v1/goals/${made.id}`, { autonomy: "autopilot" })).status).toBe(403);
		expect((await json<Goal>(await alex.patch(`/v1/goals/${made.id}`, { autonomy: "autopilot" }))).autonomy).toBe("autopilot");
		const paused = await json<Goal>(await alex.post(`/v1/goals/${made.id}/pause`, {}));
		expect(paused).toMatchObject({ state: "paused", pausedBy: { id: alex.id, name: "Alex Kim" } });
		expect(paused.needsYou).toBe(false);
		const resumed = await json<Goal>(await alex.post(`/v1/goals/${made.id}/resume`, {}));
		expect(resumed).toMatchObject({ state: "running", pausedAt: null, pausedBy: null });
		expect((await json<{ goals: Goal[] }>(await alex.get(`/v1/workspaces/${wsId}/goals`))).goals.map((g) => g.id)).toEqual([made.id]);
	});

	test("another organization does not find it", async () => {
		for (const res of [await outsider.get(`/v1/goals/${made.id}`), await outsider.post(`/v1/goals/${made.id}/pause`, {}), await outsider.patch(`/v1/goals/${made.id}`, { title: "Mine" })]) {
			expect(res.status).toBe(404);
			expect((await json<{ code: string }>(res)).code).toBe("goal_not_found");
		}
		expect((await alex.get(`/v1/goals/gol_nope`)).status).toBe(404);
		expect(await t.deps.db.select().from(goalStage).where(eq(goalStage.goalId, made.id))).toHaveLength(2);
	});
});
