import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item, ItemRelation, ItemRelationList, QueueList, Run, RunKpis, RunList, WorkResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { container, inboxEntry, inboxMessage, inboxThread, item } from "../db/schema/index.ts";
import { cancelScheduledSends, onItemDone, onRunEnded, tickInbox } from "../lib/inbox/conditions.ts";
import { reportRun, statusOf, upsertRun } from "../lib/runs/ingest.ts";
import { runsCsv } from "../lib/runs/query.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let orgId: string;
let web: string;
let api: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@work.dev", "Owner");
	orgId = await t.createOrg(owner, "Work");
	viewer = await t.addMember(owner, orgId, "viewer@work.dev", "Viewer", "viewer");
	outsider = await t.signUp("out@elsewhere.dev");
	await t.createOrg(outsider, "Elsewhere");
	web = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web", key: "WEB" });
	api = await t.addWorkspace(orgId, owner, { slug: "api", name: "Api", key: "API" });
});
afterAll(() => t.close());

const make = async (projectId: string, title: string) => {
	const res = await owner.post(`/v1/projects/${projectId}/items`, { title });
	expect(res.status).toBe(200);
	return (await res.json()) as Item;
};
const row = async (id: string) => (await t.deps.db.select().from(item).where(eq(item.id, id)))[0]!;

describe("moves (W3)", () => {
	test("a move changes the status only: no container, no agent", async () => {
		const a = await make(web, "Move me");
		const res = await owner.post(`/v1/items/${a.id}/move`, { status: "done" });
		expect(res.status).toBe(200);
		expect(((await res.json()) as Item).status).toBe("done");
		const r = await row(a.id);
		expect(r.containerId).toBeNull();
		expect(r.statusSetBy).toBe(owner.id);
		expect((await viewer.post(`/v1/items/${a.id}/move`, { status: "working" })).status).toBe(403);
		expect((await outsider.post(`/v1/items/${a.id}/move`, { status: "working" })).status).toBe(404);
	});
});

describe("relations (W3)", () => {
	test("across projects, both ways, the same one twice is one row, removal", async () => {
		const a = await make(web, "Blocker");
		const b = await make(api, "Blocked");
		const res = await owner.post(`/v1/items/${a.id}/relations`, { to: b.key, kind: "blocks" });
		expect(res.status).toBe(200);
		const rel = (await res.json()) as ItemRelation;
		expect(rel.toKey).toBe(b.key);
		expect(rel.gatesMerge).toBe(true);
		const again = (await (await owner.post(`/v1/items/${a.id}/relations`, { to: b.id, kind: "blocks" })).json()) as ItemRelation;
		expect(again.id).toBe(rel.id);
		const incoming = (await (await viewer.get(`/v1/items/${b.id}/relations`)).json()) as ItemRelationList;
		expect(incoming.incoming.map((r) => r.fromKey)).toEqual([a.key]);
		expect((await viewer.delete(`/v1/relations/${rel.id}`)).status).toBe(403);
		expect((await outsider.delete(`/v1/relations/${rel.id}`)).status).toBe(404);
		expect((await owner.delete(`/v1/relations/${rel.id}`)).status).toBe(200);
		expect(((await (await owner.get(`/v1/items/${a.id}/relations`)).json()) as ItemRelationList).outgoing).toEqual([]);
	});
});

describe("queue (W4)", () => {
	test("queued at the next free slot, after another item, reordered, taken out", async () => {
		const a = await make(web, "First");
		const b = await make(web, "Second");
		const qa = (await (await owner.post(`/v1/items/${a.id}/start`, { queue: "next_free" })).json()) as WorkResult;
		expect(qa.outcome).toBe("queued");
		expect(qa.containerId).toBeNull();
		const qb = (await (await owner.post(`/v1/items/${b.id}/start`, { queue: { after: a.key } })).json()) as WorkResult;
		expect(qb.queueEntry!.afterItemId).toBe(a.id);
		expect((await row(a.id)).derivedStatus).toBe("queued");
		const list = (await (await viewer.get(`/v1/projects/${web}/queue`)).json()) as QueueList;
		expect(list.entries.map((e) => e.itemKey)).toEqual([a.key, b.key]);
		const re = (await (await owner.post(`/v1/projects/${web}/queue/reorder`, { ids: [qb.queueEntry!.id, qa.queueEntry!.id] })).json()) as QueueList;
		expect(re.entries.map((e) => e.itemKey)).toEqual([b.key, a.key]);
		expect((await viewer.post(`/v1/items/${a.id}/start`, { queue: "next_free" })).status).toBe(403);
		expect((await owner.post(`/v1/items/${a.id}/stop`, {})).status).toBe(200);
		expect((await owner.delete(`/v1/queue/${qb.queueEntry!.id}`)).status).toBe(200);
		expect(((await (await owner.get(`/v1/projects/${web}/queue`)).json()) as QueueList).entries).toEqual([]);
	});

	test("plan answers and hand-over need a started item", async () => {
		const a = await make(web, "Not started");
		expect((await owner.post(`/v1/items/${a.id}/plan/approve`, {})).status).toBe(409);
		expect((await owner.post(`/v1/items/${a.id}/hand`, {})).status).toBe(409);
	});
});

describe("approving a plan", () => {
	test("when the work cannot start, the plan still waits for approval", async () => {
		const a = await make(web, "Planned");
		const [box] = await t.deps.db.insert(container).values({ workspaceId: web, slug: "planned", title: "Planned", instructions: "x", status: "draft", createdBy: owner.id }).returning();
		await t.deps.db.update(item).set({ containerId: box!.id, planState: "waiting_approval" }).where(eq(item.id, a.id));
		// No computer: the start is refused.
		expect((await owner.post(`/v1/items/${a.id}/plan/approve`, {})).status).toBe(409);
		expect(await row(a.id)).toMatchObject({ planState: "waiting_approval", approvedBy: null });
	});
});

describe("runs index (W40)", () => {
	test("ingest is idempotent per source and an ended run is not reopened", async () => {
		const first = await upsertRun(t.deps.db, { sourceTable: "test_run", sourceId: "tr_1", kind: "test", projectId: web, status: "running", title: "Tests" });
		const ended = await upsertRun(t.deps.db, { sourceTable: "test_run", sourceId: "tr_1", kind: "test", projectId: web, status: "failed", startedAt: new Date(Date.now() - 4000), endedAt: new Date() });
		expect(ended!.id).toBe(first!.id);
		expect(ended!.durationMs).toBeGreaterThanOrEqual(3900);
		const late = await upsertRun(t.deps.db, { sourceTable: "test_run", sourceId: "tr_1", kind: "test", projectId: web, status: "running" });
		expect(late!.status).toBe("failed");
		const second = await upsertRun(t.deps.db, { sourceTable: "test_run", sourceId: "tr_2", kind: "test", projectId: api, status: "succeeded" });
		expect(second!.number).toBe(first!.number + 1);
		expect(statusOf("passed")).toBe("succeeded");
		expect(statusOf("weird")).toBe("queued");
	});

	test("list, filter, KPIs, export and one run; outsiders see nothing", async () => {
		const list = (await (await viewer.get(`/v1/orgs/${orgId}/runs?kind=test`)).json()) as RunList;
		expect(list.runs.length).toBeGreaterThanOrEqual(2);
		const failed = (await (await viewer.get(`/v1/orgs/${orgId}/runs?status=failed&project=${web}`)).json()) as RunList;
		expect(failed.runs.every((r) => r.status === "failed" && r.projectId === web)).toBe(true);
		const elsewhere = (await (await viewer.get(`/v1/orgs/${orgId}/runs?machine=mch_none`)).json()) as RunList;
		expect(elsewhere.runs).toEqual([]);
		const kpis = (await (await viewer.get(`/v1/orgs/${orgId}/runs/kpis`)).json()) as RunKpis;
		expect(kpis.current.total).toBeGreaterThanOrEqual(2);
		expect(kpis.current.failed).toBeGreaterThanOrEqual(1);
		const csv = await viewer.get(`/v1/orgs/${orgId}/runs/export`);
		expect(csv.headers.get("content-type")).toContain("text/csv");
		const one = (await (await viewer.get(`/v1/runs/${list.runs[0]!.id}`)).json()) as Run;
		expect(one.id).toBe(list.runs[0]!.id);
		expect((await outsider.get(`/v1/runs/${list.runs[0]!.id}`)).status).toBe(404);
		expect((await outsider.get(`/v1/orgs/${orgId}/runs`)).status).toBe(404);
	});

	test("the CSV does not let a cell become a formula", () => {
		const csv = runsCsv([{ id: "run_1", number: 1, kind: "test", title: "=HYPERLINK(1)", status: "failed" } as Run]);
		expect(csv).toContain("'=HYPERLINK(1)");
	});
});

describe("snooze conditions and conditional sends (W29)", () => {
	const thread = async (subject: string) =>
		(await t.deps.db.insert(inboxThread).values({ orgId, projectId: web, source: "mail", subject }).returning())[0]!;

	test("an item done wakes its snooze; a passing run wakes, a failing one does not; time snoozes wake on the tick", async () => {
		const a = await make(web, "Wait for me");
		const th = await thread("Waiting");
		await t.deps.db.insert(inboxEntry).values({ threadId: th.id, userId: owner.id, snoozeCondition: { kind: "item_done", itemId: a.id } as never, readAt: new Date() });
		expect(await onItemDone(t.deps, a.id)).toBe(1);
		const [woken] = await t.deps.db.select().from(inboxEntry).where(eq(inboxEntry.threadId, th.id));
		expect(woken!.snoozeCondition).toBeNull();
		expect(woken!.readAt).toBeNull();

		const th2 = await thread("Tests");
		await t.deps.db.insert(inboxEntry).values({ threadId: th2.id, userId: owner.id, snoozeCondition: { kind: "run_passed", itemId: a.id } as never });
		expect((await onRunEnded(t.deps, { id: "run_x", itemId: a.id, status: "failed" })).woke).toBe(0);
		expect((await onRunEnded(t.deps, { id: "run_x", itemId: a.id, status: "succeeded" })).woke).toBe(1);

		const th3 = await thread("Later");
		await t.deps.db.insert(inboxEntry).values({ threadId: th3.id, userId: owner.id, snoozedUntil: new Date(Date.now() - 1000) });
		expect((await tickInbox({ db: t.deps.db, broker: t.deps.broker })).woke).toBeGreaterThanOrEqual(1);
	});

	test("a reported run that passes wakes the snooze on its item", async () => {
		const a = await make(web, "Green");
		const th = await thread("Green");
		await t.deps.db.insert(inboxEntry).values({ threadId: th.id, userId: owner.id, snoozeCondition: { kind: "run_passed", itemId: a.id } as never });
		await reportRun({ db: t.deps.db, broker: t.deps.broker }, { sourceTable: "test_run", sourceId: "tr_green", kind: "test", projectId: web, itemId: a.id, status: "succeeded", title: "Tests" });
		const [e] = await t.deps.db.select().from(inboxEntry).where(eq(inboxEntry.threadId, th.id));
		expect(e!.snoozeCondition).toBeNull();
	});

	test("archiving cancels the replies the person scheduled in the thread", async () => {
		const th = await thread("Scheduled");
		const [m] = await t.deps.db
			.insert(inboxMessage)
			.values({ threadId: th.id, kind: "mail_out", authorId: owner.id, body: "Later", scheduledSendAt: new Date(Date.now() + 3600_000) } as never)
			.returning();
		expect(await cancelScheduledSends(t.deps.db, th.id, owner.id)).toBe(1);
		const [after] = await t.deps.db.select().from(inboxMessage).where(eq(inboxMessage.id, m!.id));
		expect((after!.event as { cancelled?: boolean }).cancelled).toBe(true);
	});
});
