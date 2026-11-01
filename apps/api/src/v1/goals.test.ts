/**
 * Goals, against a stand-in runner: setting one makes goal.md in the workspace's docs (the sentence and a section per area with an
 * empty Decisions block), the goal's chat (a block chat whose block is the goal) and sends the sentence as its first
 * turn. The goal reads goal.md's Decisions blocks, sums agent time and cost, records agent-added sections that can be undone, shows its board, pauses and resumes, is deleted with its block, goal.md and chat, and is hidden from other
 * organizations.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docFilePrefix, docIds, pageFragment, readBlocks, readDocs } from "@yard/shared/canvas";
import { parseChatActions } from "@yard/shared/chat";
import type { Goal, GoalApps, GoalBoard } from "@yard/shared/contract";
import { RequestError } from "@yard/shared";
import { AppSpec } from "@yard/shared/protocol";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentUsage, appConfig, chat, chatMessage, container, containerRepo, docEdit, goal, notification, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { autopilotApps } from "../lib/goals/goal-apps.ts";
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
/** Turns whose end hooks have all run. A chat goes idle before its hooks run, so a turn is over once both hold. */
let hooked = 0;
const turnOver = (what: string) => until(async () => hooked >= prompts.length && (await json<{ status: string }>(await alex.get(`/v1/chats/${made.chatId}`))).status !== "running", what);
const get = async () => json<Goal>(await alex.get(`/v1/goals/${made.id}`));

beforeAll(async () => {
	t = await createTestApp();
	// Pushed after every hook the app registers, so it runs last.
	t.deps.chats.turnEnded.push(async () => void hooked++);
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

	test("setting one makes goal.md, the goal's block on the Main canvas, a block chat of the goal, and sends the sentence", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT, autonomy: "ask", repos: [{ repoId, branch: "main" }] });
		expect(res.status).toBe(200);
		made = await json<Goal>(res);
		expect(made).toMatchObject({ title: "Build my own Discord", slug: "build-my-own-discord", autonomy: "ask", phase: "decisions", state: "running", repos: [{ repoId, slug: "hearth", branch: "main" }] });
		expect(made.alwaysAsk.map((a) => a.kind)).toEqual(["apps", "secrets", "delete-data", "spend"]);
		expect(made.id).toStartWith("gol_");
		const home = docOf(docIds.workspace(wsId));
		expect(readDocs(home).find((d) => d.id === made.docId)).toMatchObject({ title: "Build my own Discord: goal", by: "Alex Kim" });
		expect(readBlocks(home).filter((b) => b.type === "goal")).toEqual([expect.objectContaining({ type: "goal", goalId: made.id, title: "Build my own Discord", by: "Alex" })]);
		const md = page(made.docId!);
		expect(md).toStartWith(`> ${STATEMENT}\n\n## Product and scope\n\n\`\`\`decisions\n\`\`\``);
		expect(md).toContain("## Limits");
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!));
		expect(row).toMatchObject({ blockId: made.id, sheetId: null, containerId: null });
		await until(() => prompts.length > 0, "the first turn");
		expect(prompts[0]).toStartWith("<!-- yard:mode=goal -->");
		expect(prompts[0]).toContain(STATEMENT);
		expect(prompts[0]).toContain("This chat is the agent of the goal “Build my own Discord” (`build-my-own-discord`).");
		expect(prompts[0]).toContain(`goal.md is the doc “Build my own Discord: goal”, the file \`docs/${docFilePrefix(made.docId!)}-build-my-own-discord-goal.md\`.`);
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

	test("a section the agent added is taken out of goal.md by Undo", async () => {
		write(made.docId!, `${page(made.docId!)}\n## Moderation\n\nWho can remove what.\n\n\`\`\`decisions\nRoles | Owner, moderator, member | recommended | Discord-style\n\`\`\`\n`);
		const change = await t.deps.chats.goals.addedSection(await t.deps.chats.goals.row(made.id), "Moderation", null);
		expect((await get()).changes[0]).toMatchObject({ kind: "section", heading: "Moderation", undoneAt: null });
		expect((await alex.post(`/v1/goals/${made.id}/changes/${change.id}/undo`, {})).status).toBe(200);
		expect(page(made.docId!)).not.toContain("Moderation");
		expect(page(made.docId!)).toContain("## Scale");
	});

	test("the Apps tab lists the app changes waiting, as diffs, and the secrets they need, without values", async () => {
		const { db } = t.deps;
		await db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: wsId, repoId, name: "web", spec: AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ port: 5173 }] }), disabled: false, updatedBy: alex.id, updatedAt: new Date() });
		const actions = [
			{ kind: "app", repo: "hearth", name: "gateway", spec: { kind: "service", start: "bun run --cwd apps/gateway start", ports: [{ name: "gateway", port: 8090 }] }, secrets: [{ name: "LIVEKIT_SECRET" }, { name: "SESSION_KEY", generate: { bytes: 32 } }], why: "WebSocket gateway for live messages" },
			{ kind: "app", repo: "hearth", name: "web", spec: { kind: "service", start: "bun run dev", ports: [{ port: 5173, forward: [{ path: "/gateway", app: "gateway" }] }] } },
		];
		const text = `Two changes.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``;
		const [msg] = await db.insert(chatMessage).values({ chatId: made.chatId!, seq: 1000, role: "agent", text, meta: { actions: parseChatActions(text) } }).returning();
		expect((await outsider.get(`/v1/goals/${made.id}/apps`)).status).toBe(404);
		const res = await viewer.get(`/v1/goals/${made.id}/apps`);
		expect(res.status).toBe(200);
		const got = await json<GoalApps>(res);
		expect(got.repos).toEqual(["hearth"]);
		expect(got.apps.map((a) => a.name)).toEqual(["web"]);
		expect(got.proposals.map((p) => ({ name: p.name, kind: p.kind, index: p.index, messageId: p.messageId, stage: p.stage }))).toEqual([
			{ name: "gateway", kind: "add", index: 0, messageId: msg!.id, stage: null },
			{ name: "web", kind: "change", index: 1, messageId: msg!.id, stage: null },
		]);
		expect(got.proposals[0]!.lines).toContainEqual({ op: "+", key: "start", text: "bun run --cwd apps/gateway start" });
		expect(got.proposals[0]!.secrets).toEqual(["LIVEKIT_SECRET", "SESSION_KEY"]);
		expect(got.proposals[1]!.lines).toEqual([{ op: "+", key: "forward", text: "/gateway → gateway" }]);
		expect(got.secretsNeeded).toEqual([{ app: "hearth/gateway", name: "LIVEKIT_SECRET" }]);
		expect((await get()).appChanges).toBe(2);
		// Skipping both leaves nothing waiting.
		for (const index of [0, 1]) expect((await alex.post(`/v1/chats/${made.chatId}/messages/${msg!.id}/apps/${index}/skip`, {})).status).toBe(200);
		expect((await json<GoalApps>(await alex.get(`/v1/goals/${made.id}/apps`))).proposals).toEqual([]);
	});

	test("on autopilot, a turn's app changes are saved, but one with a secret only a person can type waits and asks", async () => {
		const { db } = t.deps;
		await db.update(goal).set({ autonomy: "autopilot", alwaysAsk: [{ kind: "spend", label: "Over €100 a month", amount: 100 }] }).where(eq(goal.id, made.id));
		const actions = [
			{ kind: "app", repo: "hearth", name: "redis", spec: { kind: "database", engine: "redis", version: "7" } },
			{ kind: "app", repo: "hearth", name: "voice", spec: { kind: "service", start: "bun run voice" }, secrets: [{ name: "LIVEKIT_KEY" }] },
		];
		const text = `\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``;
		const [msg] = await db.insert(chatMessage).values({ chatId: made.chatId!, seq: 1001, role: "agent", text, meta: { actions: parseChatActions(text), turnId: "trn_auto" } }).returning();
		const [chatRow] = await db.select().from(chat).where(eq(chat.id, made.chatId!));
		const end = { chat: chatRow!, mode: "chat", userId: alex.id, ok: true, cancelled: false, questions: [], error: null, todos: [], continues: false, held: false, turnId: "trn_auto", itemId: null, resumesTurnId: null, steered: [], background: [] };
		await autopilotApps(t.deps, t.deps.chats.goals, end as never);
		const configs = await db.select().from(appConfig).where(eq(appConfig.workspaceId, wsId));
		expect(configs.map((c) => c.name).sort()).toEqual(["redis", "web"]);
		const waiting = (await json<GoalApps>(await alex.get(`/v1/goals/${made.id}/apps`))).proposals;
		expect(waiting.map((p) => [p.messageId, p.name])).toEqual([[msg!.id, "voice"]]);
		const [asked] = await db.select().from(notification).where(eq(notification.subject, `goalSecret:${made.id}:LIVEKIT_KEY`));
		expect(asked).toMatchObject({ userId: alex.id, kind: "needs_input" });
		await db.update(goal).set({ autonomy: "ask", alwaysAsk: made.alwaysAsk }).where(eq(goal.id, made.id));
		await alex.post(`/v1/chats/${made.chatId}/messages/${msg!.id}/apps/1/skip`, {});
	});

	test("on autopilot with App changes always asked, a turn's app change waits for a person", async () => {
		const { db } = t.deps;
		await db.update(goal).set({ autonomy: "autopilot" }).where(eq(goal.id, made.id));
		expect(made.alwaysAsk.map((a) => a.kind)).toContain("apps");
		const text = `\`\`\`json chat-actions\n${JSON.stringify([{ kind: "app", repo: "hearth", name: "queue", spec: { kind: "database", engine: "redis", version: "7" } }])}\n\`\`\``;
		const [msg] = await db.insert(chatMessage).values({ chatId: made.chatId!, seq: 1002, role: "agent", text, meta: { actions: parseChatActions(text), turnId: "trn_asks" } }).returning();
		const [chatRow] = await db.select().from(chat).where(eq(chat.id, made.chatId!));
		const end = { chat: chatRow!, mode: "chat", userId: alex.id, ok: true, cancelled: false, questions: [], error: null, todos: [], continues: false, held: false, turnId: "trn_asks", itemId: null, resumesTurnId: null, steered: [], background: [] };
		await autopilotApps(t.deps, t.deps.chats.goals, end as never);
		expect((await db.select().from(appConfig).where(eq(appConfig.workspaceId, wsId))).map((c) => c.name)).not.toContain("queue");
		expect((await json<GoalApps>(await alex.get(`/v1/goals/${made.id}/apps`))).proposals.map((p) => p.name)).toContain("queue");
		await db.update(goal).set({ autonomy: "ask" }).where(eq(goal.id, made.id));
		await alex.post(`/v1/chats/${made.chatId}/messages/${msg!.id}/apps/0/skip`, {});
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

	test("Decide all for me asks the goal's agent to decide every open row itself, as assumed", async () => {
		const n = prompts.length;
		expect((await viewer.post(`/v1/goals/${made.id}/decide-all`, {})).status).toBe(403);
		expect((await alex.post(`/v1/goals/${made.id}/decide-all`, {})).status).toBe(200);
		await until(() => prompts.length > n, "the turn");
		expect(prompts.at(-1)).toContain("Decide all for me: decide every open row of goal.md yourself. Write each one as `assumed`");
		ends.at(-1)!({ code: 0 });
		await turnOver("the turn to end");
	});

	test("on autopilot the agent is told to decide open rows as assumed, and a Limit it changes or removes in its turn is put back", async () => {
		await alex.patch(`/v1/goals/${made.id}`, { autonomy: "autopilot" });
		write(made.docId!, `${page(made.docId!)}\n## Budget\n\n\`\`\`decisions\nHosting | One VPS | open |\nSpend | Under €100 a month | limit | Your limit\nKubernetes | No | limit |\n\`\`\`\n`);
		const n = prompts.length;
		await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "Decide what you can." });
		await until(() => prompts.length > n, "the turn");
		expect(prompts.at(-1)).toContain("Autonomy: **Autopilot**. Decide open questions yourself");
		expect(prompts.at(-1)).toContain("never crosses a Limit");
		// The turn: it decides the open row (fine) but also crosses one Limit and drops the other.
		write(made.docId!, page(made.docId!).replace("Hosting | One VPS | open |", "Hosting | One VPS | assumed | Cheapest that fits 40 people").replace("Spend | Under €100 a month | limit | Your limit", "Spend | €400 a month | assumed | Voice needs more").replace("\nKubernetes | No | limit |", ""));
		ends.at(-1)!({ code: 0 });
		await turnOver("the turn to end");
		const after = page(made.docId!);
		expect(after).toContain("Hosting | One VPS | assumed | Cheapest that fits 40 people");
		expect(after).toContain("Spend | Under €100 a month | limit | Your limit");
		expect(after).toContain("Kubernetes | No | limit |");
		expect(after).not.toContain("€400");
		// The note is posted after the turn ends, so on a real Postgres it can land after the status does.
		const notes = () => t.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, made.chatId!), eq(chatMessage.role, "system")));
		await until(async () => (await notes()).some((m) => m.text.includes("2 Limits in goal.md (“Spend”, “Kubernetes”)")), "the note that the Limits were put back");
		// A Limit the person changes between turns is theirs: the next turn keeps the new one.
		write(made.docId!, page(made.docId!).replace("Spend | Under €100 a month | limit | Your limit", "Spend | Under €200 a month | limit | Raised for voice"));
		const m = prompts.length;
		await alex.post(`/v1/chats/${made.chatId}/messages`, { text: "Go on." });
		await until(() => prompts.length > m, "the next turn");
		ends.at(-1)!({ code: 0 });
		await turnOver("the next turn to end");
		expect(page(made.docId!)).toContain("Spend | Under €200 a month | limit | Raised for voice");
		await alex.patch(`/v1/goals/${made.id}`, { autonomy: "ask" });
	});

	test("the routes of stages and design rounds refuse with 410 after the same checks as before", async () => {
		const routes = ["design/keep", "stages/1/run", "stages/1/rollback", "stages/1/merge"];
		for (const route of routes) {
			expect((await viewer.post(`/v1/goals/${made.id}/${route}`, {})).status).toBe(403);
			expect((await outsider.post(`/v1/goals/${made.id}/${route}`, {})).status).toBe(404);
			const res = await alex.post(`/v1/goals/${made.id}/${route}`, {});
			expect(res.status).toBe(410);
			expect((await json<{ code: string }>(res)).code).toBe("goal_stages_removed");
		}
		expect((await alex.post(`/v1/goals/${made.id}/stages/1/feedback`, { text: "More" })).status).toBe(410);
	});

	test("Try again takes edit rights and counts the stalls afresh", async () => {
		expect((await viewer.post(`/v1/goals/${made.id}/retry`, {})).status).toBe(403);
		expect((await outsider.post(`/v1/goals/${made.id}/retry`, {})).status).toBe(404);
		await t.deps.db.update(goal).set({ stalls: 3, state: "error" }).where(eq(goal.id, made.id));
		const retried = await json<Goal>(await alex.post(`/v1/goals/${made.id}/retry`, {}));
		expect(retried).toMatchObject({ stalls: 0, state: "running" });
	});

	test("PATCH takes the review cap, concurrency, context and the board's doc side, within limits", async () => {
		const context = [{ ref: { kind: "doc", id: "doc_a" }, keptAs: "live" }];
		const got = await json<Goal>(await alex.patch(`/v1/goals/${made.id}`, { reviewCap: 4, concurrency: 2, context, boardDocOn: true }));
		expect(got).toMatchObject({ reviewCap: 4, concurrency: 2, context, boardDocOn: true });
		expect((await alex.patch(`/v1/goals/${made.id}`, { concurrency: 0 })).status).toBe(400);
		await alex.patch(`/v1/goals/${made.id}`, { reviewCap: 8, concurrency: 3 });
	});

	describe("the board", () => {
		const draft = async (goalId: string, slug: string, patch: Partial<typeof container.$inferInsert> = {}) => (await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: "The plan", status: "draft", agentState: "idle", unstarted: true, goalId, ...patch }).returning())[0]!.id;
		const board = async () => json<GoalBoard>(await alex.get(`/v1/goals/${made.id}/board`));
		const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

		test("cards go by the column rule; a project with no repository is research; doc edits and decisions are for you", async () => {
			const plan = await draft(made.id, "plan-card");
			const deferred = await draft(made.id, "deferred-card", { goalDeferredAt: new Date() });
			const working = await draft(made.id, "working-card", { status: "ready", agentState: "running", unstarted: false });
			const ready = await draft(made.id, "ready-card", { status: "done", unstarted: false });
			await t.deps.db.insert(containerRepo).values({ containerId: ready, repoId, mode: "worktree", branch: "ctr/ready-card", base: "origin/main", stats: { additions: 1, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0 } });
			const closed = await draft(made.id, "closed-card", { closedAt: new Date() });
			const [edit] = await t.deps.db.insert(docEdit).values({ workspaceId: wsId, docId: made.docId!, chatId: made.chatId!, before: "a", after: "b" }).returning();
			const [undone] = await t.deps.db.insert(docEdit).values({ workspaceId: wsId, docId: made.docId!, chatId: made.chatId!, before: "a", after: "c", state: "undone" }).returning();
			const got = await board();
			const forYou = ids(got.columns.forYou);
			expect(forYou).toEqual(expect.arrayContaining([plan, ready, edit!.id]));
			expect(forYou).not.toContain(undone!.id);
			expect(ids(got.columns.nextUp)).toContain(deferred);
			expect(ids(got.columns.working)).toContain(working);
			expect(ids(got.columns.done)).toContain(closed);
			expect(got.running).toBe(1);
			const cards = got.columns.forYou.filter((c) => c.kind === "project");
			expect(cards.find((c) => c.id === plan)).toMatchObject({ reason: "plan", research: true, deferred: false, approvedBy: null, latestScreenshot: null });
			expect(cards.find((c) => c.id === ready)).toMatchObject({ reason: "ready", research: false });
			await t.deps.db.delete(docEdit).where(eq(docEdit.chatId, made.chatId!));
			await t.deps.db.delete(container).where(eq(container.goalId, made.id));
		});

		test("Not now returns a card to Next up; a drag does the same as the button; positions are kept within a column", async () => {
			const a = await draft(made.id, "card-a", { goalPosition: 0 });
			const b = await draft(made.id, "card-b", { goalPosition: 1 });
			const c = await draft(made.id, "card-c", { goalPosition: 2 });
			let got = await json<GoalBoard>(await alex.post(`/v1/goals/${made.id}/projects/${a}/not-now`, {}));
			expect(ids(got.columns.nextUp)).toEqual([a]);
			expect(got.columns.nextUp[0]).toMatchObject({ deferred: true, status: "draft", reason: null });
			got = await json<GoalBoard>(await alex.put(`/v1/goals/${made.id}/projects/${b}/position`, { column: "nextUp", position: 0 }));
			expect(ids(got.columns.nextUp)).toEqual([b, a]);
			expect(got.columns.nextUp[0]).toMatchObject({ deferred: true });
			got = await json<GoalBoard>(await alex.put(`/v1/goals/${made.id}/projects/${a}/position`, { column: "forYou", position: 0 }));
			expect(ids(got.columns.forYou).slice(0, 2)).toEqual([a, c]);
			expect((await alex.put(`/v1/goals/${made.id}/projects/${c}/position`, { column: "done", position: 0 })).status).toBe(409);
			await t.deps.db.delete(container).where(eq(container.goalId, made.id));
		});

		test("another goal's project is not found through this goal, nor by another organization", async () => {
			const other = await t.deps.db.insert(goal).values({ workspaceId: wsId, slug: "other", title: "Other", statement: "Other" }).returning();
			const theirs = await draft(other[0]!.id, "their-card");
			expect((await alex.post(`/v1/goals/${made.id}/projects/${theirs}/not-now`, {})).status).toBe(404);
			expect((await outsider.get(`/v1/goals/${made.id}/board`)).status).toBe(404);
			expect((await outsider.post(`/v1/goals/${other[0]!.id}/projects/${theirs}/approve`, {})).status).toBe(404);
			expect((await viewer.post(`/v1/goals/${other[0]!.id}/projects/${theirs}/approve`, {})).status).toBe(403);
			await t.deps.db.delete(container).where(eq(container.id, theirs));
			await t.deps.db.delete(goal).where(eq(goal.id, other[0]!.id));
		});
	});

	test("another organization does not find it", async () => {
		for (const res of [await outsider.get(`/v1/goals/${made.id}`), await outsider.post(`/v1/goals/${made.id}/pause`, {}), await outsider.patch(`/v1/goals/${made.id}`, { title: "Mine" })]) {
			expect(res.status).toBe(404);
			expect((await json<{ code: string }>(res)).code).toBe("goal_not_found");
		}
		expect((await alex.get(`/v1/goals/gol_nope`)).status).toBe(404);
	});

	test("Delete takes edit rights and takes away the goal's block, goal.md, files and chat", async () => {
		expect((await viewer.delete(`/v1/goals/${made.id}`)).status).toBe(403);
		expect((await outsider.delete(`/v1/goals/${made.id}`)).status).toBe(404);
		const home = docOf(docIds.workspace(wsId));
		expect(readBlocks(home).some((b) => b.type === "goal" && b.goalId === made.id)).toBe(true);
		const calls: { method: string; params: unknown }[] = [];
		const call = t.deps.links.call;
		t.deps.links.call = (async (_runner: string, method: string, params: unknown) => (calls.push({ method, params }), { ok: true })) as never;
		const res = await alex.delete(`/v1/goals/${made.id}`).finally(() => (t.deps.links.call = call));
		expect(res.status).toBe(200);
		expect(calls).toContainEqual({ method: "fs.remove", params: { root: { workspaceId: wsId, scope: "workspace" }, path: `goals/${made.slug}` } });
		expect(readBlocks(home).some((b) => b.type === "goal" && b.goalId === made.id)).toBe(false);
		expect(readDocs(home).some((d) => d.id === made.docId)).toBe(false);
		expect(await t.deps.db.select().from(chat).where(eq(chat.id, made.chatId!))).toHaveLength(0);
		expect((await json<{ goals: Goal[] }>(await alex.get(`/v1/workspaces/${wsId}/goals`))).goals.map((g) => g.id)).not.toContain(made.id);
		expect((await alex.get(`/v1/goals/${made.id}`)).status).toBe(404);
		expect(published.some((p) => p.name === "goals.changed" && (p.payload as { goalId?: string }).goalId === made.id)).toBe(true);
	});
});

describe("a goal that cannot be set", () => {
	test("a step failing after goal.md leaves no goal.md, block, chat or goal behind, and says what failed", async () => {
		const chats = t.deps.chats;
		const ensureBlock = chats.ensureBlock.bind(chats);
		chats.ensureBlock = (async () => {
			throw new Error("chat table is gone");
		}) as never;
		const board = docOf(docIds.workspace(wsId));
		const docsBefore = readDocs(board).length;
		const blocksBefore = readBlocks(board).length;
		const goalsBefore = (await t.deps.db.select().from(goal)).length;
		try {
			const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: "Ship the bulk select from this prototype", autonomy: "ask" });
			expect(res.status).toBe(500);
			const body = await json<{ code: string; error: string }>(res);
			expect(body.code).toBe("goal_not_created");
			expect(body.error).toContain("its chat could not be made");
		} finally {
			chats.ensureBlock = ensureBlock;
		}
		expect(readDocs(board)).toHaveLength(docsBefore);
		expect(readBlocks(board)).toHaveLength(blocksBefore);
		expect(await t.deps.db.select().from(goal)).toHaveLength(goalsBefore);
	});
});

describe("a goal whose create fails partway", () => {
	const SENTENCE = "Add voice rooms to Hearth with push to talk.";
	/** What a create leaves in the workspace: goal rows, goal docs, goal blocks and open goal chats. */
	const leftovers = async () => {
		const home = docOf(docIds.workspace(wsId));
		return {
			goals: (await t.deps.db.select({ id: goal.id }).from(goal)).length,
			docs: readDocs(home).filter((d) => d.title.endsWith(": goal")).length,
			blocks: readBlocks(home).filter((b) => b.type === "goal").length,
			chats: (await t.deps.db.select({ blockId: chat.blockId, closedAt: chat.closedAt }).from(chat)).filter((c) => c.blockId?.startsWith("gol_") && !c.closedAt).length,
		};
	};

	test("goal.md's edit failing after it was applied leaves no goal, doc, block or chat, and answers the error", async () => {
		const before = await leftovers();
		const rooms = t.deps.rooms;
		const edit = rooms.edit;
		// The edit lands in the document, then the runner refuses it: the case where the API cannot tell what was made.
		rooms.edit = (async (docId: string, runnerId: string, change: (doc: Y.Doc) => unknown) => {
			rooms.edit = edit;
			await edit.call(rooms, docId, runnerId, change);
			throw new Error("runner refused the edit");
		}) as never;
		const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: SENTENCE });
		rooms.edit = edit;
		expect(res.status).toBe(500);
		expect(await leftovers()).toEqual(before);
	});

	test("the goal's chat failing after it was made leaves no goal, doc, block or chat, and answers the error", async () => {
		const before = await leftovers();
		const chats = t.deps.chats;
		const ensureBlock = chats.ensureBlock;
		chats.ensureBlock = (async (...args: Parameters<typeof ensureBlock>) => {
			await ensureBlock.apply(chats, args);
			throw new RequestError(409, "chat_not_made", "The block's chat could not be opened. Try again.");
		}) as never;
		const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: SENTENCE });
		chats.ensureBlock = ensureBlock;
		expect(res.status).toBe(409);
		expect((await json<{ code: string }>(res)).code).toBe("chat_not_made");
		expect(await leftovers()).toEqual(before);
	});

	test("reading the goal back failing after its first message answers the goal, which is listed", async () => {
		const goals = t.deps.chats.goals;
		const getGoal = goals.get;
		const sent = prompts.length;
		goals.get = (async () => {
			throw new Error("read failed");
		}) as never;
		const res = await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: SENTENCE });
		goals.get = getGoal;
		expect(res.status).toBe(200);
		const kept = await json<Goal>(res);
		expect(kept).toMatchObject({ title: "Add voice rooms to Hearth with push to talk", statement: SENTENCE });
		expect(kept.chatId).toBeTruthy();
		expect(kept.docId).toBeTruthy();
		await until(() => prompts.length > sent, "the first turn");
		const listed = await json<{ goals: Goal[] } | Goal[]>(await alex.get(`/v1/workspaces/${wsId}/goals`));
		expect((Array.isArray(listed) ? listed : listed.goals).map((g) => g.id)).toContain(kept.id);
		ends.at(-1)!({ code: 0 });
	});
});
