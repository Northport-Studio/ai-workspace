/** Items (plan D): the DM3 scan gate, the backfill (DM11), dual-write and numbers (DM12), derived status (DM13). */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import { canvasSheet, chat, chatQueue, container, dataMigration, goal, item, itemRepo, legacyArchive, project, repo, task } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { itemMergeJob, expectedItemCount } from "../migrate/jobs/item-merge.ts";
import { normalizeScanJob } from "../migrate/jobs/normalize-scan.ts";
import { runJob } from "../migrate/run.ts";
import { allocateItemNumber, itemFollows, refreshItemStatus, resolveItem, syncContainerItem, syncTaskItem } from "./index.ts";
import { readDescription, writeDescription } from "./description.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
let other: string;
beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@items.dev");
	orgId = await t.createOrg(owner, "Items");
	ws = await t.addWorkspace(orgId, owner, { slug: "alpha", name: "Alpha" });
	other = await t.addWorkspace(orgId, owner, { slug: "beta", name: "Beta" });
	await t.deps.db.update(project).set({ key: "ALP" }).where(eq(project.id, ws));
});
afterAll(() => t.close());

const db = () => t.deps.db;
let n = 0;
async function addContainer(projectId: string, values: Partial<typeof container.$inferInsert> = {}): Promise<typeof container.$inferSelect> {
	const [row] = await db()
		.insert(container)
		.values({ workspaceId: projectId, slug: `c-${++n}`, title: `Container ${n}`, instructions: "Do it", status: "ready", ...values })
		.returning();
	return row!;
}
async function addTask(projectId: string, number: number, values: Partial<typeof task.$inferInsert> = {}): Promise<typeof task.$inferSelect> {
	const [row] = await db()
		.insert(task)
		.values({ workspaceId: projectId, number, title: `Task ${number}`, position: number, createdBy: owner.id, ...values })
		.returning();
	return row!;
}
const itemOf = async (where: { containerId?: string; taskId?: string; legacyId?: string }) => {
	const cond = where.containerId ? eq(item.containerId, where.containerId) : where.taskId ? eq(item.taskId, where.taskId) : eq(item.legacyId, where.legacyId!);
	const [row] = await db().select().from(item).where(cond);
	return row;
};
const scope = { deps: undefined as never, done: 0, progress: async () => {} };

describe("normalize-scan (DM3)", () => {
	test("keeps a copy of each unreadable value and lets item-merge run", async () => {
		const bad = await addContainer(other, { plan: [{ nope: true }] as never });
		expect(await runJob(t.deps, normalizeScanJob, other, "test")).toBe("done");
		const kept = await db().select().from(legacyArchive).where(and(eq(legacyArchive.tableName, "container.plan"), eq(legacyArchive.rowId, bad.id)));
		expect(kept).toHaveLength(1);
		expect(kept[0]!.reason).toBe("unreadable");
		expect(kept[0]!.data).toEqual({ value: [{ nope: true }] });
		expect(await itemMergeJob.scopes(t.deps)).toContain(other);
		// A second scan adds no second copy.
		const [row] = await db().select().from(dataMigration).where(and(eq(dataMigration.name, "normalize-scan"), eq(dataMigration.scopeId, other)));
		await db().update(dataMigration).set({ state: "pending", attempt: 0 }).where(eq(dataMigration.id, row!.id));
		expect(await runJob(t.deps, normalizeScanJob, other, "test")).toBe("done");
		expect(await db().select().from(legacyArchive).where(eq(legacyArchive.rowId, bad.id))).toHaveLength(1);
		await db().update(container).set({ plan: [] }).where(eq(container.id, bad.id));
	});
});

describe("item-merge (DM11)", () => {
	test("every combination becomes the right items, numbers and parents; a rerun adds nothing", async () => {
		const g = (await db().insert(goal).values({ workspaceId: ws, slug: "launch", title: "Launch", statement: "Ship it", createdBy: owner.id }).returning())[0]!;
		const paired = await addContainer(ws, { title: "Container title", agentState: "running", plan: [{ text: "step", status: "completed" }] as never, readyToMergeAt: new Date("2026-01-02T00:00:00Z") });
		const taskWithContainer = await addTask(ws, 3, { containerId: paired.id, title: "Task title", status: "doing" });
		const taskAlone = await addTask(ws, 7, { status: "done", doneAt: new Date("2026-01-03T00:00:00Z") });
		const lone = await addContainer(ws, { goalId: g.id });
		const child = await addContainer(ws, { parentId: lone.id });
		const gone = await addContainer(ws, { deletedAt: new Date() });
		const second = await addTask(ws, 9, { containerId: paired.id });
		const sheet = (await db().insert(canvasSheet).values({ workspaceId: ws, name: "Why slow?", kind: "investigation", question: "Why is it slow?", state: "finished" }).returning())[0]!;
		const r = await db().insert(repo).values({ orgId, slug: "app", fullName: "o/app", defaultBranch: "main", cloneUrl: "https://x/o/app.git" }).returning();
		await db().insert(itemRepo).values({ containerId: paired.id, repoId: r[0]!.id, branch: "b", base: "main", mode: "worktree" } as never);

		const scanned = await runJob(t.deps, normalizeScanJob, ws, "test");
		expect(scanned).toBe("done");
		expect(await runJob(t.deps, itemMergeJob, ws, "test")).toBe("done");

		const pairedItem = (await itemOf({ taskId: taskWithContainer.id }))!;
		expect(pairedItem.containerId).toBe(paired.id);
		expect(pairedItem.number).toBe(3);
		expect(pairedItem.title).toBe("Task title");
		expect(pairedItem.agentState).toBe("running");
		expect(pairedItem.plan).toMatchObject({ v: 1, todos: [{ text: "step" }] });
		expect(pairedItem.lifecycle).toMatchObject({ v: 1, readyAt: "2026-01-02T00:00:00.000Z" });
		expect(pairedItem.orgId).toBe(orgId);
		const [ir] = await db().select({ itemId: itemRepo.itemId }).from(itemRepo).where(eq(itemRepo.containerId, paired.id));
		expect(ir!.itemId).toBe(pairedItem.id);

		const alone = (await itemOf({ taskId: taskAlone.id }))!;
		expect(alone.number).toBe(7);
		expect(alone.status).toBe("done");
		// The second task on the same container stands alone.
		expect((await itemOf({ taskId: second.id }))!.containerId).toBeNull();

		const goalItem = (await itemOf({ legacyId: g.id }))!;
		expect(goalItem.kind).toBe("goal");
		const loneItem = (await itemOf({ containerId: lone.id }))!;
		expect(loneItem.number).toBeGreaterThan(9);
		expect(loneItem.parentId).toBe(goalItem.id);
		expect((await itemOf({ containerId: child.id }))!.parentId).toBe(loneItem.id);
		expect((await itemOf({ containerId: gone.id }))!.deletedAt).not.toBeNull();
		expect((await itemOf({ legacyId: sheet.id }))!.kind).toBe("investigation");

		const counts = await expectedItemCount(db(), ws);
		expect(counts.actual).toBe(counts.expected);
		const before = await db().$count(item, eq(item.projectId, ws));
		await itemMergeJob.run({ ...scope, deps: t.deps, scopeId: ws });
		expect(await db().$count(item, eq(item.projectId, ws))).toBe(before);

		// Old identifiers resolve to the item, in this org only.
		expect((await resolveItem(db(), orgId, "T-3", ws))?.id).toBe(pairedItem.id);
		expect((await resolveItem(db(), orgId, `ALP-${loneItem.number}`))?.id).toBe(loneItem.id);
		expect((await resolveItem(db(), orgId, paired.id))?.id).toBe(pairedItem.id);
		expect((await resolveItem(db(), orgId, taskAlone.id))?.id).toBe(alone.id);
		expect((await resolveItem(db(), orgId, lone.slug, ws))?.id).toBe(loneItem.id);
		expect(await resolveItem(db(), "org_elsewhere", pairedItem.id)).toBeNull();
	});
});

describe("dual-write (DM12)", () => {
	test("a supported legacy edit updates the versioned description and the body agents read", async () => {
		const legacy = await addTask(other, 490, { body: "Original" });
		await syncTaskItem(db(), legacy.id);
		const row = (await itemOf({ taskId: legacy.id }))!;
		await writeDescription(db(), row, { body: "New editor", userId: owner.id, via: "web" });
		await db().update(task).set({ body: "Legacy editor" }).where(eq(task.id, legacy.id));
		await syncTaskItem(db(), legacy.id);
		const current = (await itemOf({ taskId: legacy.id }))!;
		expect(current.body).toBe("Legacy editor");
		expect(await readDescription(db(), current)).toMatchObject({ body: "Legacy editor", version: 3, via: "legacy" });
	});

	test("numbers come from item_seq, shared with tasks", async () => {
		const a = await allocateItemNumber(db(), other);
		const b = await allocateItemNumber(db(), other);
		expect(b).toBe(a + 1);
		await addTask(other, b + 5);
		expect(await allocateItemNumber(db(), other)).toBe(b + 6);
	});

	test("a container item takes its task's number when a task links to it, and the old number stays an alias", async () => {
		const c = await addContainer(other);
		const first = (await syncContainerItem(db(), c.id))!;
		expect(first.created).toBe(true);
		const tk = await addTask(other, 500, { containerId: c.id });
		const synced = (await syncTaskItem(db(), tk.id))!;
		expect(synced.itemId).toBe(first.itemId);
		expect(synced.number).toBe(500);
		expect((await resolveItem(db(), orgId, String(first.number), other))?.id).toBe(first.itemId);
	});

	test("two items for one piece of work merge into the task's; the other is trashed, never deleted", async () => {
		const c = await addContainer(other);
		const tk = await addTask(other, 600);
		const ci = (await syncContainerItem(db(), c.id))!;
		const ti = (await syncTaskItem(db(), tk.id))!;
		await db().insert(chat).values({ workspaceId: other, containerId: c.id, itemId: ci.itemId } as never);
		await db().update(task).set({ containerId: c.id }).where(eq(task.id, tk.id));
		const merged = (await syncTaskItem(db(), tk.id))!;
		expect(merged.itemId).toBe(ti.itemId);
		expect(merged.mergedFrom).toBe(ci.itemId);
		const [old] = await db().select().from(item).where(eq(item.id, ci.itemId));
		expect(old!.deletedAt).not.toBeNull();
		expect(old!.containerId).toBeNull();
		expect(await db().$count(chat, and(eq(chat.containerId, c.id), eq(chat.itemId, ti.itemId)))).toBe(1);
		expect((await resolveItem(db(), orgId, String(ci.number), other))?.id).toBe(ti.itemId);
	});
});

describe("derived status (DM13)", () => {
	test("each change is stored and published once", async () => {
		const events: { channel: string; name: string; payload: any }[] = [];
		const broker = { publish: (channel: string, name: string, payload: unknown) => void events.push({ channel, name, payload }) };
		const deps = { db: db(), broker: broker as never };
		const c = await addContainer(ws, { status: "draft", agentState: "idle" });
		const id = (await itemFollows(deps, { containerId: c.id }))!;
		expect(events.map((e) => e.name)).toEqual(["item.created"]);
		events.length = 0;

		await db().update(container).set({ agentState: "running" }).where(eq(container.id, c.id));
		expect(await refreshItemStatus(deps, id)).toEqual({ status: "agents_working", reason: "running" });
		expect(await refreshItemStatus(deps, id)).toEqual({ status: "agents_working", reason: "running" });
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ channel: `project:${ws}`, name: "item.moved", payload: { itemId: id, status: "agents_working" } });

		await db().update(container).set({ agentState: "idle" }).where(eq(container.id, c.id));
		const [ch] = await db().insert(chat).values({ workspaceId: ws, containerId: c.id } as never).returning();
		await db().insert(chatQueue).values({ chatId: ch!.id, userId: owner.id, text: "next" } as never);
		expect((await refreshItemStatus(deps, id))?.status).toBe("queued");
		await db().update(container).set({ agentState: "awaiting_input" }).where(eq(container.id, c.id));
		expect((await refreshItemStatus(deps, id))?.status).toBe("needs_you");
		expect(events.map((e) => e.payload.status)).toEqual(["agents_working", "queued", "needs_you"]);
		const [row] = await db().select().from(item).where(and(eq(item.id, id), isNull(item.deletedAt)));
		expect(row!.derivedStatus).toBe("needs_you");
		expect(row!.derivedReason).toBe("awaiting_input");
	});
});
