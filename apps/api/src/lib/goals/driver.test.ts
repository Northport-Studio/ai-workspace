/**
 * The goal driver against a stand-in runner and a scripted agent, a step at a time (`advance`): approved projects start
 * up to the goal's concurrency and below its review cap, on the account of who approved them with the goal's creator as
 * the fall-back; with no account the project becomes a review card and is not tried again; a finished project is told
 * once and queued on autopilot; pause, resume, the stall limit and the spend check hold; the goal is met through its agent.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, pageFragment } from "@yard/shared/canvas";
import { RequestError } from "@yard/shared";
import type { Goal, GoalBoard, GoalProjectCard } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { desc, eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentUsage, chatMessage, container, containerRepo, goal as goalTable, goalIteration, mergeQueueItem, repo, runner, workspace, workspaceRepo } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";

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
/** Who each project was started as. */
const starts: { project: string; as: string }[] = [];
const created: { title: string; instructions: string; repos: { base?: string }[] }[] = [];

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
	// Base branches on GitHub are base-branch.test.ts's: here there is no GitHub to make them on.
	// biome-ignore lint/suspicious/noExplicitAny: a private step stubbed out
	(t.deps.chats.goals as any).ensureBaseBranches = async () => {};
	// A project as the containers make and start it: its row and its worktree; no box is started here.
	let n = 0;
	t.deps.containers.create = (async (_ws: unknown, creator: { id: string }, body: { title: string; instructions: string; repos: { base?: string }[] }) => {
		const slug = `project-${++n}`;
		created.push(body);
		const [row] = await db.insert(container).values({ workspaceId: wsId, slug, title: body.title, instructions: body.instructions, status: "draft", agentState: "idle", unstarted: true, createdBy: creator.id }).returning();
		await db.insert(containerRepo).values({ containerId: row!.id, repoId, mode: "worktree", branch: `ctr/${slug}`, base: `origin/${body.repos[0]?.base ?? "main"}` });
		return row;
	}) as never;
	t.deps.containers.start = (async (row: { id: string }, actor: { id: string }) => {
		starts.push({ project: row.id, as: actor.id });
		const [next] = await db.update(container).set({ status: "ready", agentState: "running", unstarted: false, startedBy: actor.id }).where(eq(container.id, row.id)).returning();
		return next;
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("the goal driver", () => {
	const goals = () => t.deps.chats.goals;
	const row = (id: string) => goals().row(id);
	/** Sets a goal and ends its first turn with nothing open, so what follows is the driver's. */
	async function ready(body: Record<string, unknown> = {}): Promise<Goal> {
		const made = await setGoal(body);
		write(made.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | About 40 | you |\n\`\`\`\n`);
		await answer(made.chatId!, "Decided what was open.");
		starts.length = 0;
		return made;
	}
	const add = async (made: Goal, title: string) => (await goals().addProject(await row(made.id), alex.id, { title, plan: `# ${title}\n\n- [ ] It works` })).id;
	/** Takes the driver's steps, up to the turn its wake starts. */
	const wake = async (id: string) => {
		const before = turns.length;
		await driver().advance(id);
		await until(() => turns.length > before, "the wake's turn");
	};
	const board = async (id: string) => json<GoalBoard>(await alex.get(`/v1/goals/${id}/board`));
	const titles = (cards: GoalBoard["columns"]["nextUp"]) => cards.flatMap((c) => (c.kind === "project" ? [c.title] : []));
	const finish = async (id: string, patch: Partial<typeof container.$inferInsert> = {}) => {
		await t.deps.db.update(container).set({ status: "done", agentState: "idle", ...patch }).where(eq(container.id, id));
		await t.deps.db.update(containerRepo).set({ stats: { additions: 1, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0 } }).where(eq(containerRepo.containerId, id));
	};

	test("is off under API tests unless asked for, so each step here is taken by hand", () => {
		expect(driver().enabled).toBe(false);
	}, 30_000);

	test("a goal's first turn is the iteration `first`; the prompt names the projects, not stages or phases", async () => {
		const made = await setGoal({ autonomy: "autopilot" });
		expect((await iterations(made.id)).map((i) => [i.index, i.reason, i.endedAt])).toEqual([[1, "first", null]]);
		const prompt = turns.at(-1)!.prompt;
		expect(prompt).toContain("This is iteration 1 of the goal. This is the goal's first turn.");
		expect(prompt).toContain('yard goal project add "<title>" --plan');
		for (const gone of ["yard goal plan", "yard goal phase", "yard goal design", "yard goal stage"]) expect(prompt).not.toContain(gone);
		await answer(made.chatId!, "Started.");
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("yard goal project add: a draft with the plan as its spec, last on the board, on the goal's branch, waiting for approval", async () => {
		const made = await ready({ repos: [{ repoId, branch: "goal/discord" }] });
		const first = await add(made, "Foundation");
		const second = await add(made, "Text chat");
		expect(created.at(-1)).toMatchObject({ title: "Text chat", flow: "spec", start: false, instructions: "# Text chat\n\n- [ ] It works", repos: [{ repoId, mode: "worktree", base: "goal/discord" }] });
		const rows = await t.deps.db.select().from(container).where(eq(container.goalId, made.id)).orderBy(container.goalPosition);
		expect(rows.map((r) => [r.id, r.goalPosition, r.status])).toEqual([[first, 0, "draft"], [second, 1, "draft"]]);
		await driver().advance(made.id);
		expect(starts).toEqual([]);
		const seen = await board(made.id);
		expect(seen.columns.forYou.map((c) => (c as { reason?: string }).reason)).toEqual(["plan", "plan"]);
		expect(seen).toMatchObject({ reviewCount: 2, reviewCap: 8, concurrency: 3, running: 0 });
		expect((await row(made.id)).state).toBe("waiting");
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("concurrency is respected: Autopilot starts up to it, and the next once one is out of the way", async () => {
		const made = await ready({ autonomy: "autopilot" });
		await t.deps.db.update(goalTable).set({ concurrency: 2 }).where(eq(goalTable.id, made.id));
		const ids = [await add(made, "A"), await add(made, "B"), await add(made, "C")];
		await driver().advance(made.id);
		expect(starts.map((s) => s.project)).toEqual(ids.slice(0, 2));
		await driver().advance(made.id);
		expect(starts).toHaveLength(2);
		expect((await board(made.id)).running).toBe(2);
		await t.deps.db.update(container).set({ closedAt: new Date(), agentState: "idle" }).where(eq(container.id, ids[0]!));
		await driver().advance(made.id);
		expect(starts.map((s) => s.project)).toEqual(ids);
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("new work pauses at the review cap, also for an approved project, and goes on below it", async () => {
		const made = await ready();
		await t.deps.db.update(goalTable).set({ reviewCap: 2 }).where(eq(goalTable.id, made.id));
		const [a, b, c] = [await add(made, "A"), await add(made, "B"), await add(made, "C")];
		// B and C wait for review: at the cap, so approving A leaves it in Next up.
		const held = await json<GoalBoard>(await alex.post(`/v1/goals/${made.id}/projects/${a}/approve`, {}));
		expect(starts).toEqual([]);
		expect(titles(held.columns.nextUp)).toEqual(["A"]);
		expect(held.reviewCount).toBe(2);
		await driver().advance(made.id);
		expect(starts).toEqual([]);
		await alex.post(`/v1/goals/${made.id}/projects/${b}/not-now`, {});
		await driver().advance(made.id);
		expect(starts).toEqual([{ project: a, as: alex.id }]);
		expect((await board(made.id)).columns.forYou.map((x) => x.id)).toEqual([c]);
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("a project runs on who approved it, falls back to the creator, and with neither becomes a review card that is not retried", async () => {
		const made = await ready();
		const mira = await t.signUp("mira@northport.dev", "Mira Lund");
		const without = new Set<string>();
		const resolve = t.deps.agents.resolve;
		const tried: string[] = [];
		t.deps.agents.resolve = (async (userId: string, ...rest: unknown[]) => {
			tried.push(userId);
			if (without.has(userId)) throw new RequestError(412, "agent_not_connected", "Connect an agent account first.");
			return (resolve as (...a: unknown[]) => unknown)(userId, ...rest);
		}) as never;
		try {
			const approver = await add(made, "Approver");
			const row1 = await goals().project(await row(made.id), approver);
			await goals().approve(await row(made.id), { ...row1 }, { id: mira.id, name: "Mira Lund", email: "mira@northport.dev" });
			expect(starts.at(-1)).toEqual({ project: approver, as: mira.id });
			expect((await t.deps.db.select().from(container).where(eq(container.id, approver)))[0]!.approvedBy).toBe(mira.id);

			without.add(mira.id);
			const fallback = await add(made, "Fallback");
			await goals().approve(await row(made.id), await goals().project(await row(made.id), fallback), { id: mira.id, name: "Mira Lund", email: "mira@northport.dev" });
			expect(starts.at(-1)).toEqual({ project: fallback, as: alex.id });

			without.add(alex.id);
			const nobody = await add(made, "Nobody");
			const before = starts.length;
			await goals().approve(await row(made.id), await goals().project(await row(made.id), nobody), { id: mira.id, name: "Mira Lund", email: "mira@northport.dev" });
			expect(starts).toHaveLength(before);
			const card = (await board(made.id)).columns.forYou.find((c) => c.id === nobody) as GoalProjectCard;
			expect(card).toMatchObject({ reason: "no_account", blocked: "no_account", approvedBy: { id: mira.id, name: "Mira Lund" } });
			expect(card.blockedReason).toContain("agent account");

			// Not tried again by the driver...
			tried.length = 0;
			await driver().advance(made.id);
			await driver().advance(made.id);
			expect(tried).toEqual([]);
			expect(starts).toHaveLength(before);

			// ...until someone acts on the card.
			without.clear();
			await alex.post(`/v1/goals/${made.id}/projects/${nobody}/approve`, {});
			expect(starts.at(-1)).toEqual({ project: nobody, as: alex.id });
		} finally {
			t.deps.agents.resolve = resolve;
		}
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("the wake reasons: a project that finished is told once, one stuck once per stop, a resume says so", async () => {
		const made = await ready();
		const id = await add(made, "A");
		await alex.post(`/v1/goals/${made.id}/projects/${id}/approve`, {});
		await finish(id);
		await t.deps.db.update(container).set({ criteriaDone: 1, criteriaTotal: 1 }).where(eq(container.id, id));
		await wake(made.id);
		let it = (await iterations(made.id)).at(-1)!;
		expect(it).toMatchObject({ reason: "project-finished", containerId: id });
		const said = await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(eq(chatMessage.chatId, made.chatId!)).orderBy(desc(chatMessage.seq)).limit(1);
		expect(said[0]!.text).toMatch(/^Goal driver · iteration \d+: The project project-\d+ finished$/);
		write(made.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | About 40 | you |\nHosting | One VPS | you |\n\`\`\`\n`);
		await answer(made.chatId!, "Noted it.");
		const count = (await iterations(made.id)).length;
		await driver().advance(made.id);
		expect(await iterations(made.id)).toHaveLength(count);
		expect((await board(made.id)).columns.forYou.map((c) => (c as { reason?: string }).reason)).toEqual(["ready"]);

		await t.deps.db.update(container).set({ status: "done", criteriaDone: 0, criteriaTotal: 1 }).where(eq(container.id, id));
		await wake(made.id);
		it = (await iterations(made.id)).at(-1)!;
		expect(it).toMatchObject({ reason: "project-stuck", containerId: id });
		write(made.docId!, `> ${STATEMENT}\n\n## Scale\n\n\`\`\`decisions\nUsers | About 40 | you |\n\`\`\`\n`);
		await answer(made.chatId!, "Looked into it.");
		const told = (await iterations(made.id)).length;
		await driver().advance(made.id);
		expect(await iterations(made.id)).toHaveLength(told);

		expect((await json<Goal>(await alex.post(`/v1/goals/${made.id}/pause`, {}))).state).toBe("paused");
		await driver().advance(made.id);
		expect(await iterations(made.id)).toHaveLength(told);
		await t.deps.db.update(container).set({ closedAt: new Date() }).where(eq(container.id, id));
		await alex.post(`/v1/goals/${made.id}/resume`, {});
		await wake(made.id);
		expect((await iterations(made.id)).at(-1)!.reason).toBe("resumed");
		await answer(made.chatId!, "Carried on.");
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("on Autopilot a finished project goes into the merge queue as who approved it, unless the workspace asks before merging", async () => {
		// A new workspace asks before merging (its "Ask before"): the project waits for a person's Merge.
		const waiting = await ready({ autonomy: "autopilot" });
		const held = await add(waiting, "Held");
		await driver().advance(waiting.id);
		await finish(held, { criteriaDone: 1, criteriaTotal: 1, approvedBy: alex.id });
		await wake(waiting.id);
		expect(await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, held))).toEqual([]);
		await answer(waiting.chatId!, "Noted.");
		await driver().advance(waiting.id);
		expect(await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, held))).toEqual([]);
		await alex.post(`/v1/goals/${waiting.id}/close`, {});

		await t.deps.db.update(workspace).set({ askBefore: [{ kind: "secrets", label: "New secrets" }] }).where(eq(workspace.id, wsId));
		const made = await ready({ autonomy: "autopilot" });
		const id = await add(made, "A");
		await driver().advance(made.id);
		await finish(id, { criteriaDone: 1, criteriaTotal: 1, approvedBy: alex.id });
		await wake(made.id);
		const items = await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, id));
		expect(items.map((i) => [i.state, i.queuedBy])).toEqual([["queued", alex.id]]);
		await answer(made.chatId!, "Noted.");
		await alex.post(`/v1/goals/${made.id}/close`, {});
		await t.deps.db.update(workspace).set({ askBefore: [] }).where(eq(workspace.id, wsId));
	}, 30_000);

	test("three iterations that change nothing stop it until Try again", async () => {
		const made = await ready();
		for (let i = 0; i < 3; i++) {
			await wake(made.id);
			await answer(made.chatId!, "Nothing to report.");
		}
		const stopped = await get(made.id);
		expect(stopped).toMatchObject({ state: "error", stalls: 3, waitingFor: "stuck" });
		const before = turns.length;
		await driver().advance(made.id);
		expect(turns).toHaveLength(before);
		const retried = await json<Goal>(await alex.post(`/v1/goals/${made.id}/retry`, {}));
		expect(retried).toMatchObject({ stalls: 0, state: "running" });
		await wake(made.id);
		expect(turns.length).toBe(before + 1);
		await answer(made.chatId!, "Asked.");
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("passing the spend always asked about pauses it, and a Resume goes on past it", async () => {
		const made = await ready({ alwaysAsk: [{ kind: "spend", label: "Over €5", amount: 5 }] });
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		await t.deps.db.insert(agentUsage).values({ orgId: ws!.orgId, workspaceId: wsId, chatId: made.chatId!, provider: "fake", accountKind: "signin", durationMs: 60_000, costUsd: 9, ok: "ok" });
		await driver().advance(made.id);
		expect((await row(made.id)).state).toBe("paused");
		await alex.post(`/v1/goals/${made.id}/resume`, {});
		await wake(made.id);
		expect((await row(made.id)).state).not.toBe("paused");
		await answer(made.chatId!, "Going on.");
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("reaching the budget pauses it by the budget; Resume is refused until the budget is raised, which resumes it", async () => {
		const made = await ready();
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		const id = await add(made, "A");
		await t.deps.db.update(container).set({ approvedBy: alex.id }).where(eq(container.id, id));
		// A budget at or below what was spent is refused.
		await t.deps.db.insert(agentUsage).values({ orgId: ws!.orgId, workspaceId: wsId, chatId: made.chatId!, provider: "fake", accountKind: "signin", durationMs: 60_000, costUsd: 18, ok: "ok" });
		const low = await alex.put(`/v1/goals/${made.id}/budget`, { budgetCents: 1_800 });
		expect(low.status).toBe(409);
		expect(((await low.json()) as { code: string }).code).toBe("goal_budget_below_spend");
		const set = await json<Goal>(await alex.put(`/v1/goals/${made.id}/budget`, { budgetCents: 5_000 }));
		expect(set).toMatchObject({ budgetCents: 5_000, state: "running", pausedReason: null });

		// The spend reaches it: the driver pauses the goal by the budget, starts no project and wakes no turn.
		await t.deps.db.insert(agentUsage).values({ orgId: ws!.orgId, workspaceId: wsId, chatId: made.chatId!, provider: "fake", accountKind: "signin", durationMs: 60_000, costUsd: 32, ok: "ok" });
		const before = turns.length;
		await driver().advance(made.id);
		expect(await get(made.id)).toMatchObject({ state: "paused", pausedReason: "budget", pausedBy: null, budgetCents: 5_000 });
		expect(starts).toHaveLength(0);
		expect(turns).toHaveLength(before);
		const [said] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, made.chatId!)).orderBy(desc(chatMessage.seq)).limit(1);
		expect(said?.text).toContain("Budget reached: $50 of $50.");
		// Approving the plan while at the budget starts nothing either.
		expect((await alex.post(`/v1/goals/${made.id}/projects/${id}/approve`, {})).status).toBe(200);
		expect(starts).toHaveLength(0);

		const refused = await alex.post(`/v1/goals/${made.id}/resume`, {});
		expect(refused.status).toBe(409);
		expect(((await refused.json()) as { code: string }).code).toBe("goal_budget_reached");

		// Raised to $80: it resumes at once and starts the approved project.
		const raised = await json<Goal>(await alex.put(`/v1/goals/${made.id}/budget`, { budgetCents: 8_000 }));
		expect(raised).toMatchObject({ state: "running", pausedReason: null, budgetCents: 8_000 });
		await driver().advance(made.id);
		expect(starts.map((s) => s.project)).toEqual([id]);

		// A person's pause stays a person's: clearing the budget does not resume it.
		await alex.post(`/v1/goals/${made.id}/pause`, {});
		const cleared = await json<Goal>(await alex.put(`/v1/goals/${made.id}/budget`, { budgetCents: null }));
		expect(cleared).toMatchObject({ state: "paused", pausedReason: "person", budgetCents: null });
		await alex.post(`/v1/goals/${made.id}/close`, {});
	}, 30_000);

	test("when every project is done a last check runs, and yard goal met ends it", async () => {
		const made = await ready();
		const id = await add(made, "A");
		await t.deps.db.update(container).set({ closedAt: new Date(), approvedBy: alex.id }).where(eq(container.id, id));
		await wake(made.id);
		expect((await iterations(made.id)).at(-1)!.reason).toBe("verify");
		await goals().set(made.id, { state: "done" });
		await answer(made.chatId!, "It holds.");
		expect(await get(made.id)).toMatchObject({ state: "done", waitingFor: "met" });
	}, 30_000);

});
