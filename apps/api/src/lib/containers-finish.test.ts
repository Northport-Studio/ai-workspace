/**
 * When an implement turn ends well, the project turns done: by the agent's CLI to-do list, or by its progress file
 * (`state: done`, every step done) when a to-do of the turn was left open.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { ProjectProgress } from "@yard/shared";
import { CARRY_ON_MARK, type ChatRow } from "./chat/engine.ts";
import { MAX_CARRY_ONS } from "./containers.ts";
import { chat, chatMessage, chatQueue, container, containerRepo, repo, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

const progress = (state: ProjectProgress["state"], marks: ("done" | "pending")[]): ProjectProgress => ({
	state,
	currentPhase: null,
	updated: null,
	lastAction: null,
	phases: [{ title: null, steps: marks.map((status, i) => ({ n: i + 1, text: `Step ${i + 1}`, status, note: null, commit: null })) }],
});

/** An implement turn of a working project ending well, with a to-do of the CLI's still pending; the project's stage after. */
async function endTurn(filed: ProjectProgress | null): Promise<string> {
	const [ctr] = await t.deps.db
		.insert(container)
		.values({ workspaceId: wsId, slug: `p-${crypto.randomUUID().slice(0, 8)}`, title: "Bulk select", instructions: "x", status: "ready", agentState: "running", startedBy: alex.id, progress: filed })
		.returning();
	const turn = {
		chat: { containerId: ctr!.id } as ChatRow,
		mode: "implement",
		userId: alex.id,
		ok: true,
		cancelled: false,
		questions: [],
		error: null,
		todos: [{ text: "Push the branch", status: "pending" }],
		background: [],
	};
	// The project's canvas block cannot be updated without a runner; the stage is stored before that.
	for (const hook of t.deps.chats.turnEnded) await hook(turn as never).catch(() => {});
	const [row] = await t.deps.db.select().from(container).where(eq(container.id, ctr!.id));
	return row!.status;
}

describe("an implement turn that ends well", () => {
	test("with a to-do open but a finished progress file, is done", async () => {
		expect(await endTurn(progress("done", ["done", "done"]))).toBe("done");
	});

	test("with a to-do open and the progress file not finished, stays working", async () => {
		expect(await endTurn(progress("done", ["done", "pending"]))).toBe("ready");
		expect(await endTurn(progress("working", ["done", "done"]))).toBe("ready");
		expect(await endTurn(null)).toBe("ready");
	});
});

describe("an implement turn that stops early", () => {
	const OPEN = { done: 0, total: 2, open: [{ text: "Bulk bar", reason: null }, { text: "Range select", reason: null }] };

	/** A project with two open criteria, its chat and its stored state; `end` runs one turn end against it. */
	async function project(values: Partial<typeof container.$inferInsert> = {}) {
		const [ctr] = await t.deps.db
			.insert(container)
			.values({ workspaceId: wsId, slug: `s-${crypto.randomUUID().slice(0, 8)}`, title: "Bulk select", instructions: "x", status: "ready", agentState: "running", startedBy: alex.id, criteriaDone: OPEN.done, criteriaTotal: OPEN.total, criteriaOpen: OPEN.open, ...values })
			.returning();
		const [row] = await t.deps.db.insert(chat).values({ workspaceId: wsId, containerId: ctr!.id, kind: "main", userId: alex.id }).returning();
		const end = async (over: Record<string, unknown> = {}) => {
			const turn = { chat: row, mode: "implement", userId: alex.id, ok: true, cancelled: false, questions: [], error: null, todos: [], background: [], turnId: `evc_${crypto.randomUUID()}`, itemId: null, resumesTurnId: null, steered: [], ...over };
			for (const hook of t.deps.chats.turnEnded) await hook(turn as never).catch(() => {});
			await t.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, row!.id));
		};
		const stage = async () => (await t.deps.db.select().from(container).where(eq(container.id, ctr!.id)))[0]!;
		const said = async () => (await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, row!.id))).map((m) => m.text);
		const queued = () => t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, row!.id));
		return { ctr: ctr!, row: row!, end, stage, said, queued };
	}

	test("is asked to carry on instead of being done, then reads as stopped", async () => {
		const p = await project();
		const carried: string[] = [];
		const queue = t.deps.chats.queueCarryOn.bind(t.deps.chats);
		t.deps.chats.queueCarryOn = async (row, input) => {
			carried.push(input.text);
			return queue(row, input);
		};
		await p.end();
		expect((await p.stage()).status).toBe("ready");
		await p.end({ resumesTurnId: "evc_earlier" });
		await p.end({ resumesTurnId: "evc_earlier" });
		t.deps.chats.queueCarryOn = queue;
		expect(carried).toHaveLength(MAX_CARRY_ONS);
		expect(carried[0]).toStartWith(CARRY_ON_MARK);
		expect(carried[0]).toContain("Range select");
		expect((await p.stage()).status).toBe("ready");
		expect((await p.said()).at(-1)).toContain("stopped early");
	});

	test("a progress file that says blocked or done, and reasons for every criterion, are not a stop", async () => {
		const blocked = await project({ progress: progress("blocked", ["pending"]) });
		await blocked.end();
		const answered = await project({ criteriaOpen: OPEN.open.map((item) => ({ ...item, reason: "needs the full e2e suite" })) });
		await answered.end();
		for (const p of [blocked, answered]) expect((await p.said()).join("\n")).not.toContain("carry on");
		expect((await answered.stage()).status).toBe("done");
	});

	test("nothing is committed or pushed while background work runs or after a stop", async () => {
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId: ws!.orgId, name: `box-${crypto.randomUUID().slice(0, 8)}`, tokenHash: crypto.randomUUID(), version: "0.66.0" }).returning();
		await t.deps.db.update(workspace).set({ runnerId: r!.id, autoPush: true }).where(eq(workspace.id, wsId));
		const links = t.deps.links as unknown as { isOnline: (id: string) => boolean; call: (...args: unknown[]) => Promise<unknown> };
		const { isOnline, call } = links;
		const calls: string[] = [];
		links.isOnline = () => true;
		links.call = async (_runner, method) => {
			calls.push(String(method));
			if (method === "container.status") throw new Error("not measured here");
			return { sha: "abc" };
		};
		try {
			const p = await project();
			await t.deps.db.insert(containerRepo).values({ containerId: p.ctr.id, repoId: (await aRepo(ws!.orgId)).id, mode: "worktree", branch: "ctr/x", base: "origin/main", stats: { head: "h", additions: 1, deletions: 0, commits: 3, dirty: 2, pushed: false, unpushed: 3, aheadBase: 3, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] } });
			const running = { id: "p1", pid: 1, command: "sleep 100", startedAt: new Date().toISOString(), state: "running" };
			await p.end({ background: [running] });
			expect((await p.said()).at(-1)).toContain("background work is still running");
			await p.end();
			await p.end({ resumesTurnId: "evc_earlier" });
			await p.end({ resumesTurnId: "evc_earlier" });
			expect((await p.said()).at(-1)).toContain("Nothing was pushed automatically");
			expect(calls.filter((m) => m === "git.commit" || m === "git.push")).toEqual([]);
		} finally {
			Object.assign(links, { isOnline, call });
			await t.deps.db.update(workspace).set({ runnerId: null, autoPush: false }).where(eq(workspace.id, wsId));
		}
	});
});

const aRepo = async (orgId: string) => {
	const name = `r${crypto.randomUUID().slice(0, 8)}`;
	const [r] = await t.deps.db.insert(repo).values({ orgId, slug: name, fullName: `northport/${name}`, cloneUrl: `https://github.com/northport/${name}.git`, defaultBranch: "main" } as never).returning();
	return r!;
};
