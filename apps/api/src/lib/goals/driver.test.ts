/**
 * The goal driver against a stand-in runner and a scripted agent, a step at a time (`advance`), with nobody writing in
 * the goal's chat between steps: an Autopilot goal goes from its first turn to stage 1 started; a finished stage is
 * queued for merge and checkpointed once merged; Ask me waits at a question and holds a finished stage for Merge;
 * a pause stops it and Resume carries it on; three iterations that change nothing stop it until Try again; passing
 * the spend always asked about pauses it; and when every stage is done a last check marks the goal met.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, pageFragment } from "@yard/shared/canvas";
import type { Goal } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { and, desc, eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentUsage, chatMessage, container, containerRepo, goalIteration, goalStage, mergeQueueItem, repo, runner, workspace, workspaceRepo } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { GOAL_DRIVER_MARK } from "./model.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const STATEMENT = "Build my own Discord for my gaming group.";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
/** Every turn the runner was asked for: its prompt, and how to make the agent answer and end it. */
const turns: { prompt: string; say(text: string): void; end(code?: number): void }[] = [];
/** Turns whose end hooks have all run. The chat is idle before they run, and on a real Postgres they can still be going. */
let ended = 0;

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
const write = (docId: string, markdown: string) => {
	const doc = docOf(docIds.workspace(wsId));
	doc.transact(() => applyMarkdownToFragment(pageFragment(doc, docId), markdown, "file"));
};
const get = async (id: string) => json<Goal>(await alex.get(`/v1/goals/${id}`));
const driver = () => t.deps.chats.goals.driver;
const idle = (chatId: string) => until(async () => (await json<{ status: string }>(await alex.get(`/v1/chats/${chatId}`))).status !== "running", "the turn to end");
const iterations = async (goalId: string) => t.deps.db.select().from(goalIteration).where(eq(goalIteration.goalId, goalId)).orderBy(goalIteration.index);

/** Ends the last turn: the agent says `text` (and may change goal.md or the plan first). */
async function answer(chatId: string, text: string, code = 0) {
	const turn = turns.at(-1)!;
	const before = ended;
	turn.say(text);
	turn.end(code);
	await idle(chatId);
	await until(() => ended > before, "the turn's end hooks");
}

/** Sets a goal through the API, its first turn answered as the agent would: rows decided, nothing open. */
async function setGoal(body: Record<string, unknown>): Promise<Goal> {
	const made = await json<Goal>(await alex.post(`/v1/workspaces/${wsId}/goals`, { statement: STATEMENT, repos: [{ repoId, branch: "main" }], ...body }));
	await until(() => turns.length > 0 && turns.at(-1)!.prompt.includes(made.slug), "the first turn");
	return made;
}

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	// Nothing merges on its own: the merge queue's steps are not taken here.
	t.deps.mergeQueue.shutdown();
	// Pushed after the goals' own hooks, so it runs once they are done.
	t.deps.chats.turnEnded.push(async () => void ended++);
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.24.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "useyard", name: "useyard.app", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });

	links.isOnline = () => true;
	links.version = () => "0.24.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		let listener: (event: unknown) => void = () => {};
		const turn = { prompt: params.prompt, say: (text: string) => listener({ type: "message", text }), end: (code = 0) => listener({ type: "done", code }) };
		turns.push(turn);
		return { sid: `s${turns.length}`, runnerId: r!.id, write() {}, close() {}, onData: (l: (event: unknown) => void) => void (listener = l), onEnd() {} };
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
	// A stage's project, as the containers make it: its row and its worktree; no box is started here.
	let n = 0;
	t.deps.containers.create = (async (_ws: unknown, _actor: unknown, body: { title: string; instructions: string }) => {
		const slug = `stage-${++n}`;
		const [row] = await db.insert(container).values({ workspaceId: wsId, slug, title: body.title, instructions: body.instructions, status: "ready", agentState: "running" }).returning();
		await db.insert(containerRepo).values({ containerId: row!.id, repoId, mode: "worktree", branch: `ctr/${slug}`, base: "origin/main", stats: { additions: 3, deletions: 0, commits: 2, dirty: 0, pushed: true, unpushed: 0, aheadBase: 2, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] } });
		return row;
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("the goal driver", () => {
	let auto: Goal;

	test("is off under API tests unless asked for, so each step here is taken by hand", () => {
		expect(driver().enabled).toBe(false);
	}, 30_000);

	test("an Autopilot goal goes from its first turn to stage 1 started, with nobody writing in its chat", async () => {
		auto = await setGoal({ autonomy: "autopilot" });
		expect((await iterations(auto.id)).map((i) => [i.index, i.reason, i.endedAt])).toEqual([[1, "first", null]]);
		expect(turns.at(-1)!.prompt).toContain("This is iteration 1 of the goal. This is the goal's first turn.");
		expect(turns.at(-1)!.prompt).toContain("then decide what they leave open yourself (as `assumed`, with your reason)");
		expect(turns.at(-1)!.prompt).toContain("Yard's goal driver carries the goal on between turns.");
		expect(turns.at(-1)!.prompt).not.toContain("follow it with `yard project list`");
		// The first turn: the agent decides what the sentence leaves open and writes the plan.
		write(auto.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | About 40 | you |\nHosting | One VPS | assumed | Cheapest that fits\n\`\`\`\n`);
		await t.deps.chats.goals.setPlan(await t.deps.chats.goals.row(auto.id), { stages: [{ title: "Foundation", criteria: ["Sign in by link"] }, { title: "Text chat", criteria: ["Channels and messages"] }] });
		await answer(auto.chatId!, "Decided scale and hosting, and wrote a plan of two stages.");
		const [first] = await iterations(auto.id);
		expect(first).toMatchObject({ reason: "first", outcome: "progress", summary: "Decided scale and hosting, and wrote a plan of two stages." });
		expect(first!.endedAt).not.toBeNull();

		const before = turns.length;
		await driver().advance(auto.id);
		const got = await get(auto.id);
		expect(got.stages[0]).toMatchObject({ index: 1, state: "building", containerSlug: "stage-1" });
		expect(got.phase).toBe("build");
		expect(got.iteration).toMatchObject({ index: 2, reason: "stage-start", outcome: "progress", running: false });
		expect(got.iteration!.detail).toContain("Stage 1 started: the project stage-1");
		// Its project is at work: the goal's agent is not woken.
		expect(turns.length).toBe(before);
	}, 30_000);

	test("a stage whose project finished with every criterion ticked is queued for merge, then checkpointed once merged", async () => {
		const { db } = t.deps;
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, auto.id), eq(goalStage.index, 1)));
		await db.update(container).set({ status: "done", agentState: "idle", criteriaTotal: 1, criteriaDone: 1 }).where(eq(container.id, stage!.containerId!));
		await driver().advance(auto.id);
		const [queued] = await db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, stage!.containerId!));
		expect(queued).toMatchObject({ state: "queued", method: "squash", queuedBy: alex.id });
		expect((await get(auto.id)).iteration).toMatchObject({ reason: "stage-finished" });
		// Queued: nothing more until it merges.
		const n = (await iterations(auto.id)).length;
		await driver().advance(auto.id);
		expect((await iterations(auto.id)).length).toBe(n);

		// Merged (the queue's work): the stage is done with nobody opening the goal's page, and the agent is woken.
		await db.update(containerRepo).set({ prState: "merged", prNumber: 7 }).where(eq(containerRepo.containerId, stage!.containerId!));
		await db.update(mergeQueueItem).set({ state: "merged" }).where(eq(mergeQueueItem.id, queued!.id));
		const before = turns.length;
		await driver().advance(auto.id);
		const [done] = await db.select().from(goalStage).where(eq(goalStage.id, stage!.id));
		expect(done!.state).toBe("done");
		await until(() => turns.length > before, "the agent woken");
		expect(turns.at(-1)!.prompt).toContain("A stage was merged");
		expect(turns.at(-1)!.prompt).toMatch(/This is iteration \d+ of the goal\. Yard's goal driver woke you: Stage 1 \(Foundation\) was merged/);
		const messages = await db.select().from(chatMessage).where(eq(chatMessage.chatId, auto.chatId!)).orderBy(desc(chatMessage.seq));
		const line = messages.find((m) => m.role === "system" && m.text.startsWith("Goal driver"));
		expect(line!.text).toMatch(/^Goal driver · iteration \d+: Stage 1 \(Foundation\) was merged$/);
		expect(messages.some((m) => m.text.startsWith(GOAL_DRIVER_MARK))).toBe(false);
		await answer(auto.chatId!, "Stage 1 is in. Starting stage 2 next.");
		// On autopilot the next stage starts after the turn.
		await driver().advance(auto.id);
		expect((await get(auto.id)).stages[1]).toMatchObject({ state: "building", containerSlug: "stage-2" });
	}, 30_000);

	test("with merge always asked, a finished stage waits for Merge; Merge queues it", async () => {
		const { db } = t.deps;
		await alex.patch(`/v1/goals/${auto.id}`, { alwaysAsk: [{ kind: "merge", label: "Merging a stage into the base branch" }] });
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, auto.id), eq(goalStage.index, 2)));
		await db.update(container).set({ status: "done", agentState: "idle", criteriaTotal: 1, criteriaDone: 1 }).where(eq(container.id, stage!.containerId!));
		await driver().advance(auto.id);
		expect(await db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, stage!.containerId!))).toEqual([]);
		const waiting = await get(auto.id);
		expect(waiting).toMatchObject({ waitingFor: "merge", readyToMerge: 2, state: "waiting", needsYou: true });
		expect(waiting.waiting.map((w) => w.kind)).toContain("merge");
		const merged = await json<Goal>(await alex.post(`/v1/goals/${auto.id}/stages/2/merge`, {}));
		expect(merged.readyToMerge).toBeNull();
		expect(await db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, stage!.containerId!))).toHaveLength(1);
	}, 30_000);

	test("every stage done: a last verify iteration, then the goal is met", async () => {
		const { db } = t.deps;
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, auto.id), eq(goalStage.index, 2)));
		await db.update(containerRepo).set({ prState: "merged", prNumber: 8 }).where(eq(containerRepo.containerId, stage!.containerId!));
		await db.update(mergeQueueItem).set({ state: "merged" }).where(eq(mergeQueueItem.containerId, stage!.containerId!));
		const woken = turns.length;
		await driver().advance(auto.id);
		await until(() => turns.length > woken, "the stage-merged wake");
		expect(turns.at(-1)!.prompt).toContain("Stage 2 (Text chat) was merged");
		await answer(auto.chatId!, "Stage 2 is in.");
		const before = turns.length;
		await driver().advance(auto.id);
		await until(() => turns.length > before, "the verify wake");
		expect(turns.at(-1)!.prompt).toContain("Every stage is done");
		expect((await get(auto.id)).iteration).toMatchObject({ reason: "verify", running: true });
		await t.deps.chats.goals.set(auto.id, { phase: "met" });
		await answer(auto.chatId!, "Every criterion holds on main. The goal is met.");
		await driver().advance(auto.id);
		const met = await get(auto.id);
		expect(met).toMatchObject({ phase: "met", state: "done", waitingFor: "met" });
		const last = (await db.select().from(chatMessage).where(eq(chatMessage.chatId, auto.chatId!)).orderBy(desc(chatMessage.seq)).limit(1))[0];
		expect(last!.text).toBe("The goal is met: every stage is done and its criteria are checked.");
	}, 30_000);

	test("on Ask me the goal waits at a question, and the driver sends nothing while it is open", async () => {
		const ask = await setGoal({ autonomy: "ask", alwaysAsk: [] });
		write(ask.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | | open |\n\`\`\`\n`);
		await answer(ask.chatId!, 'How many people?\n\n```json chat-questions\n[{ "id": "users", "question": "How many people will use it in its first year?", "type": "choice", "options": ["Under 100", "Thousands"] }]\n```');
		const before = turns.length;
		const n = (await iterations(ask.id)).length;
		await driver().advance(ask.id);
		await driver().advance(ask.id);
		expect(turns.length).toBe(before);
		expect((await iterations(ask.id)).length).toBe(n);
		expect(await get(ask.id)).toMatchObject({ state: "waiting", waitingFor: "question", needsYou: true });

		// The person answers: a turn of its own, an iteration marked as answered.
		await alex.post(`/v1/chats/${ask.chatId}/messages`, { text: "Under 100" });
		await until(() => turns.length > before, "the answer's turn");
		expect((await get(ask.id)).iteration).toMatchObject({ reason: "answered", running: true });
		write(ask.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | Under 100 | you |\n\`\`\`\n`);
		await answer(ask.chatId!, "Noted: under 100 people.");
		expect((await get(ask.id)).iteration).toMatchObject({ reason: "answered", outcome: "progress" });
		await alex.post(`/v1/goals/${ask.id}/close`, {});
	}, 30_000);

	test("Keep this design and app changes settled wake the agent with that reason", async () => {
		const g = await setGoal({ autonomy: "autopilot", alwaysAsk: [{ kind: "apps", label: "App and domain changes" }] });
		write(g.docId!, `> ${STATEMENT}\n\n## UI\n\n\`\`\`decisions\nLook | Calm, dark | you |\n\`\`\`\n`);
		await t.deps.chats.goals.set(g.id, { phase: "design", designRound: 1, designRoundAt: new Date() });
		await answer(g.chatId!, "Round 1 of the design is ready.");
		await driver().advance(g.id);
		expect(await get(g.id)).toMatchObject({ waitingFor: "design", state: "waiting" });
		const before = turns.length;
		await alex.post(`/v1/goals/${g.id}/design/keep`, {});
		await driver().advance(g.id);
		await until(() => turns.length > before, "the design-kept wake");
		expect(turns.at(-1)!.prompt).toContain("Design round 1 was kept");
		expect((await get(g.id)).iteration).toMatchObject({ reason: "design-kept", running: true });

		// The turn proposes an app change: it waits for the person, and skipping it carries the goal on.
		const actions = [{ kind: "app", repo: "hearth", name: "web", spec: { kind: "service", start: "bun run dev", ports: [{ port: 5173 }] } }];
		await answer(g.chatId!, `The web app.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``);
		await driver().advance(g.id);
		expect((await get(g.id)).waitingFor).toBe("apps");
		const [msg] = await t.deps.db.select().from(chatMessage).where(and(eq(chatMessage.chatId, g.chatId!), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		const m = turns.length;
		expect((await alex.post(`/v1/chats/${g.chatId}/messages/${msg!.id}/apps/0/skip`, {})).status).toBe(200);
		await until(async () => (await t.deps.chats.goals.pendingApps(await t.deps.chats.goals.row(g.id))).length === 0, "the skip");
		await Bun.sleep(50);
		await driver().advance(g.id);
		await until(() => turns.length > m, "the apps-applied wake");
		expect((await get(g.id)).iteration).toMatchObject({ reason: "apps-applied" });
		await answer(g.chatId!, "Going on without it.");
		await alex.post(`/v1/goals/${g.id}/close`, {});
	}, 30_000);

	test("a paused goal starts no iteration until Resume, which carries it on", async () => {
		const g = await setGoal({ autonomy: "autopilot", alwaysAsk: [] });
		write(g.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | | open |\n\`\`\`\n`);
		await answer(g.chatId!, "One row is open.");
		await alex.post(`/v1/goals/${g.id}/pause`, {});
		const before = turns.length;
		const n = (await iterations(g.id)).length;
		await driver().advance(g.id);
		expect(turns.length).toBe(before);
		expect((await iterations(g.id)).length).toBe(n);
		expect((await get(g.id)).waitingFor).toBe("paused");

		await alex.post(`/v1/goals/${g.id}/resume`, {});
		await driver().advance(g.id);
		await until(() => turns.length > before, "the resumed wake");
		expect(turns.at(-1)!.prompt).toContain("The goal was resumed");
		expect((await get(g.id)).iteration).toMatchObject({ reason: "resumed", running: true });
		await answer(g.chatId!, "Picked it up again.");

		// A closed goal starts none at all.
		await alex.post(`/v1/goals/${g.id}/close`, {});
		const m = turns.length;
		await driver().advance(g.id);
		expect(turns.length).toBe(m);
	}, 30_000);

	test("three iterations in a row that change nothing stop it, with a reason in the chat, until Try again", async () => {
		const g = await setGoal({ autonomy: "autopilot", alwaysAsk: [] });
		write(g.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | | open |\n\`\`\`\n`);
		await answer(g.chatId!, "Read goal.md.");
		for (let i = 0; i < 3; i++) {
			const before = turns.length;
			await driver().advance(g.id);
			await until(() => turns.length > before, `wake ${i + 1}`);
			await answer(g.chatId!, "Thinking about it.");
		}
		const stuck = await get(g.id);
		expect(stuck).toMatchObject({ state: "error", stalls: 3, waitingFor: "stuck" });
		expect(stuck.iterations.slice(0, 3).map((i) => i.outcome)).toEqual(["no-change", "no-change", "no-change"]);
		const said = await t.deps.db.select().from(chatMessage).where(and(eq(chatMessage.chatId, g.chatId!), eq(chatMessage.role, "system")));
		expect(said.some((m) => m.text.startsWith("The goal driver stopped: the last 3 iterations changed nothing"))).toBe(true);
		const before = turns.length;
		await driver().advance(g.id);
		expect(turns.length).toBe(before);

		const retried = await json<Goal>(await alex.post(`/v1/goals/${g.id}/retry`, {}));
		expect(retried).toMatchObject({ stalls: 0, state: "running" });
		await driver().advance(g.id);
		await until(() => turns.length > before, "the retry wake");
		expect(turns.at(-1)!.prompt).toContain("Trying again");
		await answer(g.chatId!, "Decided it.");
		await alex.post(`/v1/goals/${g.id}/close`, {});
	}, 30_000);

	test("agent cost passing the spend always asked about this month pauses the goal and says so", async () => {
		const g = await setGoal({ autonomy: "autopilot", alwaysAsk: [{ kind: "spend", label: "Over €100 a month", amount: 100 }] });
		write(g.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | | open |\n\`\`\`\n`);
		await answer(g.chatId!, "One row is open.");
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		await t.deps.db.insert(agentUsage).values({ orgId: ws!.orgId, workspaceId: wsId, chatId: g.chatId!, provider: "fake", accountKind: "signin", durationMs: 60_000, costUsd: 140, ok: "ok" });
		const before = turns.length;
		await driver().advance(g.id);
		expect(turns.length).toBe(before);
		expect((await get(g.id)).state).toBe("paused");
		const [last] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, g.chatId!)).orderBy(desc(chatMessage.seq)).limit(1);
		expect(last!.text).toBe("Paused: this goal's agents cost €140 this month, over the €100 it always asks about. Resume to go on, or raise the amount under Always asks.");
		// Resumed, it goes on: the amount was passed before.
		await alex.post(`/v1/goals/${g.id}/resume`, {});
		await driver().advance(g.id);
		await until(() => turns.length > before, "the resumed wake");
		expect((await get(g.id)).state).toBe("running");
		await answer(g.chatId!, "Going on.");
		await alex.post(`/v1/goals/${g.id}/close`, {});
	}, 30_000);

});
