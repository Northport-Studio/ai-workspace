/**
 * The merge queue's conflict-resolution bookkeeping, with stubbed chats and runner: a resolving turn that ends with no
 * question is never reported as one (also when an earlier turn left the chat at `awaiting_input`), a turn that ends
 * before `chats.send` returns is still the queue's, and GitHub's `conflicting → unknown → conflicting` after a push is
 * one "has conflicts" line per head commit.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ChatGitEvent } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { chat, chatMessage, container, containerRepo, feedbackEntry, item as itemTable, itemRelation, mergeQueueItem, org, repo, user, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import type { TurnEnd } from "./chat/engine.ts";
import type { MergeQueue } from "./merge-queue.ts";

let t: TestApp;
let mq: MergeQueue;
/** The queue's private steps, called one at a time here (in the app they run in `advance`). */
let internals: {
	whileResolving(item: unknown, row: unknown, end: TurnEnd | null): Promise<string>;
	resolve(item: unknown, row: unknown, actor: unknown, stuck: unknown, inProgress: boolean): Promise<string>;
	onTurnEnd(end: TurnEnd): Promise<void>;
	step(item: unknown): Promise<string>;
	ended: Map<string, TurnEnd>;
};
const ws = { id: "", orgId: "" };
let repoRow: typeof repo.$inferSelect;
let actor: { id: string; name: string; email: string };
let n = 0;

async function project() {
	const slug = `p${++n}`;
	const [row] = await t.deps.db.insert(container).values({ workspaceId: ws.id, slug, title: slug, instructions: slug, status: "done" }).returning();
	await t.deps.db.insert(containerRepo).values({ containerId: row!.id, repoId: repoRow.id, mode: "worktree", branch: `ctr/${slug}`, base: "origin/main", prNumber: n, prUrl: `https://github.com/northport/atlas/pull/${n}`, prState: "open", stats: { additions: 1, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0, aheadBase: 1, behindBase: 1, upstreamBehind: 0, operation: null, conflicted: [] } });
	const [c] = await t.deps.db.insert(chat).values({ workspaceId: ws.id, containerId: row!.id, userId: actor.id }).returning();
	return { row: row!, chat: c! };
}

const item = async (containerId: string) => (await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, containerId)))[0]!;

function end(chatRow: typeof chat.$inferSelect, extra: Partial<TurnEnd> = {}): TurnEnd {
	return { chat: chatRow, mode: "chat", userId: actor.id, ok: true, cancelled: false, questions: [], error: null, todos: [], continues: false, held: false, turnId: "evc_turn", itemId: null, resumesTurnId: null, steered: [], background: [], ...extra };
}

beforeAll(async () => {
	t = await createTestApp();
	mq = t.deps.mergeQueue;
	// No timers: each step is called by the test.
	mq.shutdown();
	internals = mq as never;
	const [o] = await t.deps.db.insert(org).values({ slug: "northport", name: "Northport" }).returning();
	const [w] = await t.deps.db.insert(workspace).values({ orgId: o!.id, slug: "assets", name: "Assets" }).returning();
	Object.assign(ws, { id: w!.id, orgId: o!.id });
	[repoRow] = (await t.deps.db.insert(repo).values({ orgId: o!.id, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning()) as [typeof repo.$inferSelect];
	const [u] = await t.deps.db.insert(user).values({ email: "alex@northport.dev", name: "Alex", passwordHash: "x" }).returning();
	actor = { id: u!.id, name: u!.name, email: u!.email };

	// Nothing runs: the chats are idle, and the worktrees are as the rows say.
	t.deps.chats.isRunning = () => false;
	t.deps.chats.queue = (async () => []) as never;
	t.deps.containers.refresh = (async (row: unknown) => row) as never;
	t.deps.containers.announceRow = () => {};
});

afterAll(async () => {
	await t?.close();
});

describe("a resolving turn", () => {
	test("that ends with no question is not reported as asking one, though an earlier turn left the chat awaiting input", async () => {
		const { row, chat: c } = await project();
		// An earlier turn asked something nobody answered: the chat still says awaiting_input.
		await t.deps.chats.post(c, { role: "agent", text: "Which colour?", meta: { questions: [{ id: "q1", question: "Which colour?", type: "text" }] } as never });
		await t.deps.db.update(chat).set({ status: "awaiting_input" }).where(eq(chat.id, c.id));
		await Bun.sleep(5);
		await t.deps.db.insert(mergeQueueItem).values({ workspaceId: ws.id, containerId: row.id, position: n, state: "resolving", queuedBy: actor.id, attempts: 1, chatId: c.id, turnId: "que_resolve" });
		// The queue's turn replied without a question.
		await t.deps.chats.post(c, { role: "agent", text: "Resolved and committed.", meta: { questions: [] } as never });

		// Its end was not recorded (a kick between the chat's status and the turn-end hooks), and then it was.
		for (const e of [null, end(c, { itemId: "que_resolve" })]) {
			const before = await item(row.id);
			expect(await internals.whileResolving(before, row, e)).toBe("again");
			const after = await item(row.id);
			expect(after.state).toBe("preparing");
			expect(after.error ?? "").not.toContain("asked a question");
			await t.deps.db.update(mergeQueueItem).set({ state: "resolving", chatId: c.id, turnId: "que_resolve" }).where(eq(mergeQueueItem.id, after.id));
		}
		const lines = (await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(eq(chatMessage.chatId, c.id))).map((m) => m.text);
		expect(lines.some((l) => l.includes("asked a question"))).toBe(false);
	});

	test("that asks a question after the queue's message is reported with it", async () => {
		const { row, chat: c } = await project();
		await t.deps.db.insert(mergeQueueItem).values({ workspaceId: ws.id, containerId: row.id, position: n, state: "resolving", queuedBy: actor.id, attempts: 1, chatId: c.id, turnId: "que_resolve" });
		await Bun.sleep(5);
		await t.deps.chats.post(c, { role: "agent", text: "Keep which side?", meta: { questions: [{ id: "q1", question: "Keep the base's colour or ours?", type: "text" }] } as never });
		expect(await internals.whileResolving(await item(row.id), row, null)).toBe("next");
		const after = await item(row.id);
		expect(after.state).toBe("failed");
		expect(after.error).toBe("The agent asked a question while resolving conflicts: Keep the base's colour or ours? Answer it in the chat, then Retry.");
	});

	test("that ends before chats.send returns is still recorded", async () => {
		const { row, chat: c } = await project();
		await t.deps.db.insert(mergeQueueItem).values({ workspaceId: ws.id, containerId: row.id, position: n, state: "preparing", queuedBy: actor.id });
		const send = t.deps.chats.send;
		let sentId: string | undefined;
		// The turn starts and ends before `send` answers.
		t.deps.chats.send = (async (chatRow: typeof chat.$inferSelect, _sender: unknown, input: { id?: string }) => {
			sentId = input.id;
			await internals.onTurnEnd(end(chatRow, { itemId: input.id ?? null }));
			return { id: input.id, chatId: chatRow.id };
		}) as never;
		try {
			const before = await item(row.id);
			expect(await internals.resolve(before, row, actor, { slug: "atlas", branch: `ctr/${row.slug}`, base: "origin/main", files: ["notes.md"] }, false)).toBe("wait");
		} finally {
			t.deps.chats.send = send;
		}
		const after = await item(row.id);
		expect(after).toMatchObject({ state: "resolving", chatId: c.id, turnId: sentId, attempts: 1 });
		expect(internals.ended.get(after.id)?.itemId).toBe(sentId!);
	});

	test("steered into another turn, or carried on after a cut-off, is still the queue's", async () => {
		const { row, chat: c } = await project();
		await t.deps.db.insert(mergeQueueItem).values({ workspaceId: ws.id, containerId: row.id, position: n, state: "resolving", queuedBy: actor.id, attempts: 1, chatId: c.id, turnId: "que_mine" });
		const id = (await item(row.id)).id;
		await internals.onTurnEnd(end(c, { itemId: "que_other", turnId: "evc_a", steered: ["que_mine"], continues: true }));
		expect(internals.ended.has(id)).toBe(false);
		await internals.onTurnEnd(end(c, { itemId: "que_resume", turnId: "evc_b", resumesTurnId: "evc_a" }));
		expect(internals.ended.get(id)?.turnId).toBe("evc_b");
		// Someone else's turn in the same chat is not.
		internals.ended.delete(id);
		await internals.onTurnEnd(end(c, { itemId: "que_other2", turnId: "evc_c" }));
		expect(internals.ended.has(id)).toBe(false);
	});
});

describe("conflict lines", () => {
	test("conflicting → unknown → conflicting on the same base is one line; a new base is another", async () => {
		const { row, chat: c } = await project();
		const pr = { number: n, url: `https://github.com/northport/atlas/pull/${n}`, state: "open" as const };
		const record = (mergeable: "conflicting" | "unknown" | "mergeable", baseSha: string) => t.deps.containers.recordPr(ws.id, row.slug, repoRow.id, { ...pr, mergeable, baseSha });
		const conflictLines = async () =>
			(await t.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, c.id), eq(chatMessage.role, "system")))).filter((m) => (m.meta.git as ChatGitEvent | undefined)?.kind === "pr_conflicting").length;
		await record("conflicting", "a".repeat(40));
		await record("unknown", "a".repeat(40));
		await record("conflicting", "a".repeat(40));
		expect(await conflictLines()).toBe(1);
		expect(await t.deps.containers.conflictSaid(row, "atlas", n)).toBe(true);
		await record("unknown", "b".repeat(40));
		await record("conflicting", "b".repeat(40));
		expect(await conflictLines()).toBe(2);
	});
});

describe("feedback the project was made from", () => {
	test("is done and archived once the project's pull requests are merged", async () => {
		const { row } = await project();
		const made = [{ kind: "project" as const, id: row.id, title: row.title, byId: actor.id, byName: actor.name, at: new Date().toISOString() }];
		const [entry] = await t.deps.db.insert(feedbackEntry).values({ orgId: ws.orgId, workspaceId: ws.id, source: "api", kind: "feature", title: "Saved filters", body: "", status: "in_progress", made }).returning();
		const pr = { number: n, url: `https://github.com/northport/atlas/pull/${n}` };
		// Still open: it stays in progress, in the inbox.
		await t.deps.containers.recordPr(ws.id, row.slug, repoRow.id, { ...pr, state: "open", mergeable: "mergeable" });
		expect((await t.deps.db.select().from(feedbackEntry).where(eq(feedbackEntry.id, entry!.id)))[0]).toMatchObject({ status: "in_progress", archivedAt: null });
		await t.deps.containers.recordPr(ws.id, row.slug, repoRow.id, { ...pr, state: "merged" }, { name: "Alex", onGitHub: false });
		const [after] = await t.deps.db.select().from(feedbackEntry).where(eq(feedbackEntry.id, entry!.id));
		expect(after).toMatchObject({ status: "done", statusProjectId: row.id, statusByName: "Alex" });
		expect(after!.archivedAt).not.toBeNull();
		await t.deps.db.delete(feedbackEntry).where(eq(feedbackEntry.id, entry!.id));
	});
});

describe("queueing", () => {
	test("a project with open criteria not blocked by the base branch is refused with criteria_open, unless forced", async () => {
		const { row } = await project();
		await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.containerId, row.id));
		const [wsRow] = await t.deps.db.select().from(workspace).where(eq(workspace.id, ws.id));
		const blocked = { text: "`bun run check` passes", reason: "blocked by base branch", blocked: null };
		const open = { text: "Docs updated", reason: null, blocked: null };
		await t.deps.db.update(container).set({ criteriaDone: 1, criteriaTotal: 3, criteriaOpen: [blocked, open] }).where(eq(container.id, row.id));
		const options = { method: "squash" as const, closeAfter: false };
		const refused = await mq.enqueue(wsRow!, [row.id], actor, options).catch((err) => err);
		expect(refused).toMatchObject({ status: 409, code: "criteria_open" });
		expect(String(refused.message)).toContain("1 of 3 open");
		expect(await t.deps.db.select().from(mergeQueueItem).where(eq(mergeQueueItem.containerId, row.id))).toHaveLength(0);

		// Only blocked ones left: queued.
		await t.deps.db.update(container).set({ criteriaDone: 2, criteriaOpen: [blocked] }).where(eq(container.id, row.id));
		expect((await mq.enqueue(wsRow!, [row.id], actor, options)).skipped).toEqual([]);
		await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.containerId, row.id));

		// An open one again: refused, then queued with force.
		await t.deps.db.update(container).set({ criteriaDone: 1, criteriaOpen: [blocked, open] }).where(eq(container.id, row.id));
		await expect(mq.enqueue(wsRow!, [row.id], actor, options)).rejects.toMatchObject({ code: "criteria_open" });
		expect((await mq.enqueue(wsRow!, [row.id], actor, { ...options, force: true })).skipped).toEqual([]);
	});
});

describe("blocking items", () => {
	test("merge waits while a blocking item in another project is open", async () => {
		const { row, chat: c } = await project();
		await t.deps.db.delete(mergeQueueItem).where(eq(mergeQueueItem.containerId, row.id));
		const [other] = await t.deps.db.insert(workspace).values({ orgId: ws.orgId, slug: "infra", name: "Infra", key: "INF" }).returning();
		await t.deps.db.update(workspace).set({ key: "AST" }).where(eq(workspace.id, ws.id));
		const [blocker] = await t.deps.db.insert(itemTable).values({ orgId: ws.orgId, projectId: other!.id, number: 7, title: "Rotate the keys" }).returning();
		const [blocked] = await t.deps.db.insert(itemTable).values({ orgId: ws.orgId, projectId: ws.id, number: 1, title: row.title, containerId: row.id }).returning();
		await t.deps.db.insert(itemRelation).values({ orgId: ws.orgId, fromItemId: blocker!.id, toItemId: blocked!.id, kind: "blocks", gatesMerge: true });

		// By hand: refused, before GitHub is asked anything.
		await expect(t.deps.containers.mergePrs(row, actor as never, "squash")).rejects.toMatchObject({ status: 409, code: "merge_blocked" });

		// In the queue: it waits, and the chat says why.
		await t.deps.db.insert(mergeQueueItem).values({ workspaceId: ws.id, containerId: row.id, position: n, state: "queued", queuedBy: actor.id });
		expect(await internals.step(await item(row.id))).toBe("wait");
		expect((await item(row.id)).state).toBe("waiting");
		const lines = (await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(eq(chatMessage.chatId, c.id))).map((m) => m.text);
		expect(lines).toContain("Merge queue: The merge waits for INF-7 to be done: it blocks this merge.");

		// A relation that does not gate the merge, or a blocker that is done, holds nothing.
		await t.deps.db.update(itemTable).set({ derivedStatus: "done" }).where(eq(itemTable.id, blocker!.id));
		const after = await t.deps.containers.mergePrs(row, actor as never, "squash").catch((err) => err);
		expect(after?.code).not.toBe("merge_blocked");
		await t.deps.db.update(itemTable).set({ derivedStatus: "planned" }).where(eq(itemTable.id, blocker!.id));
		await t.deps.db.update(itemRelation).set({ gatesMerge: false }).where(and(eq(itemRelation.fromItemId, blocker!.id), eq(itemRelation.toItemId, blocked!.id)));
		expect((await t.deps.containers.mergePrs(row, actor as never, "squash").catch((err) => err))?.code).not.toBe("merge_blocked");
	});
});

describe("reordering", () => {
	test("moves only the waiting items, into the places they held, and refuses one not waiting", async () => {
		const [w] = await t.deps.db.insert(workspace).values({ orgId: ws.orgId, slug: "reorder", name: "Reorder" }).returning();
		const wsRow = w!;
		const rows = [];
		for (const slug of ["r1", "r2", "r3", "r4"]) {
			const [row] = await t.deps.db.insert(container).values({ workspaceId: wsRow.id, slug, title: slug, instructions: slug, status: "done" }).returning();
			rows.push(row!);
		}
		const [merging, a, b, c] = rows as [typeof container.$inferSelect, typeof container.$inferSelect, typeof container.$inferSelect, typeof container.$inferSelect];
		await t.deps.db.insert(mergeQueueItem).values([
			{ workspaceId: wsRow.id, containerId: merging.id, position: 1, state: "merging", queuedBy: actor.id },
			{ workspaceId: wsRow.id, containerId: a.id, position: 2, state: "queued", queuedBy: actor.id },
			{ workspaceId: wsRow.id, containerId: b.id, position: 4, state: "queued", queuedBy: actor.id },
			{ workspaceId: wsRow.id, containerId: c.id, position: 7, state: "queued", queuedBy: actor.id },
		]);
		await mq.reorder(wsRow, [c.id, a.id], actor);
		const order = (await mq.list(wsRow.id)).items.map((i) => [i.slug, i.position]);
		expect(order).toEqual([
			["r1", 1],
			["r4", 2],
			["r2", 3],
			["r3", 4],
		]);
		await expect(mq.reorder(wsRow, [merging.id], actor)).rejects.toMatchObject({ status: 409, code: "merge_queue_not_waiting" });
	});
});
