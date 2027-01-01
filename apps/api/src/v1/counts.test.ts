import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { entity, entityComponent, feedbackEntry, item } from "../db/schema/index.ts";
import { watchCounts } from "../lib/counts.ts";
import { channels } from "@yard/shared/protocol";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
let open: string;
let closed: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@counts.test", "Owner");
	orgId = await t.createOrg(owner, "Counts");
	member = await t.addMember(owner, orgId, "mia@counts.test", "Mia");
	outsider = await t.signUp("eve@elsewhere.test", "Eve");
	await t.createOrg(outsider, "Elsewhere");
	open = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" } as never);
	closed = await t.addWorkspace(orgId, owner, { slug: "vault", name: "Vault", key: "VLT", orgAccess: "none" } as never);
	await t.deps.db.insert(item).values([
		{ orgId, projectId: open, number: 1, title: "Planned" },
		{ orgId, projectId: open, number: 2, title: "Mine", derivedStatus: "needs_you", assigneeUserId: member.id },
		{ orgId, projectId: open, number: 3, title: "Done", derivedStatus: "done" },
		{ orgId, projectId: closed, number: 1, title: "Hidden" },
	]);
});
afterAll(() => t.close());

type Body = { scope: string; counts: Record<string, Record<string, number>> };
const get = async (who: TestUser, query: string, status = 200): Promise<Body> => {
	const res = await who.get(`/v1/orgs/${orgId}/counts?${query}`);
	expect(res.status).toBe(status);
	return (await res.json()) as Body;
};

describe("counts", () => {
	test("items count open work, per view, only in projects the caller can open", async () => {
		const all = await get(member, "scope=all");
		expect(all.counts.items).toEqual({ "": 2, mine: 1, active: 1, backlog: 1 });
		// In a project, Backlog is the Cycles page's: every open item in no cycle (the planned one and the one that needs you).
		expect((await get(member, "scope=SHED&app=items")).counts).toEqual({ items: { "": 2, mine: 1, active: 1, backlog: 2 } });
		// The owner sees the closed project too.
		expect((await get(owner, "scope=all")).counts.items![""]).toBe(3);
	});

	test("feedback counts what is new in the inbox of the projects the caller can open", async () => {
		const entry = (workspaceId: string, title: string, extra: Partial<typeof feedbackEntry.$inferInsert> = {}) => ({ orgId, workspaceId, source: "form" as const, kind: "bug" as const, title, body: title, ...extra });
		await t.deps.db.insert(feedbackEntry).values([entry(open, "New"), entry(open, "Seen", { status: "seen" }), entry(open, "Archived", { archivedAt: new Date() }), entry(closed, "Hidden")]);
		expect((await get(member, "scope=all")).counts.feedback).toEqual({ "": 1, new: 1 });
		expect((await get(owner, "scope=all&app=feedback")).counts).toEqual({ feedback: { "": 2, new: 2 } });
	});

	test("studio counts new Worth showing and videos that need review, in projects the caller can open", async () => {
		let n = 0;
		const add = async (workspaceId: string, kind: string, state: string, deleted = false) => {
			const id = `${kind}:ent_counts${++n}`;
			await t.deps.db.insert(entity).values({ id, kind, orgId, workspaceId, ownerMod: "studio", deletedAt: deleted ? new Date() : null });
			await t.deps.db.insert(entityComponent).values({ entityId: id, type: "Status", data: { state } });
		};
		await add(open, "studio.showcase", "new");
		await add(open, "studio.showcase", "new");
		await add(open, "studio.showcase", "drafting");
		await add(open, "studio.showcase", "new", true);
		await add(open, "studio.video", "needs review");
		await add(open, "studio.video", "drafting");
		await add(closed, "studio.showcase", "new");
		expect((await get(member, "scope=all")).counts.studio).toEqual({ "": 3, new: 2, review: 1 });
		expect((await get(member, "scope=SHED&app=studio")).counts).toEqual({ studio: { "": 3, new: 2, review: 1 } });
		expect((await get(owner, "scope=all&app=studio")).counts.studio).toEqual({ "": 4, new: 3, review: 1 });
	});

	test("apps not built yet count 0, and every place answers", async () => {
		const { counts } = await get(member, "scope=all");
		expect(counts.canvas).toEqual({ "": 0 });
		expect(counts.runs).toEqual({ "": 0, running: 0, failed: 0 });
		expect(Object.keys(counts)).toContain("home");
		expect((await get(member, "app=someone-elses")).counts).toEqual({ "someone-elses": { "": 0 } });
	});

	test("a project the caller cannot open, or another org, is not found", async () => {
		await get(member, "scope=VLT", 404);
		await get(member, "scope=NOPE", 404);
		await get(member, "scope=lowercase", 400);
		expect((await outsider.get(`/v1/orgs/${orgId}/counts`)).status).toBe(404);
	});

	test("item events send the project's shared counts once, on the org's channel", async () => {
		const seen: { name: string; payload: unknown }[] = [];
		const untap = t.deps.broker.tap((channel, name, payload) => {
			if (channel === channels.org(orgId) && name === "counts") seen.push({ name, payload });
		});
		const stop = watchCounts(t.deps.db, t.deps.broker, 10);
		t.deps.broker.publish(channels.project(open), "item.changed", { id: "x" });
		t.deps.broker.publish(channels.project(open), "item.changed", { id: "y" });
		await new Promise((r) => setTimeout(r, 80));
		stop();
		untap();
		const views = seen.map((s) => s.payload as { scope: string; app: string; view: string; n: number });
		expect(views.every((v) => v.scope === "SHED" && v.app === "items")).toBe(true);
		expect(Object.fromEntries(views.map((v) => [v.view, v.n]))).toEqual({ "": 2, active: 1, backlog: 2 });
	});

	test("a Studio entity change sends the project's studio counts", async () => {
		const seen: { app: string; view: string; n: number }[] = [];
		const untap = t.deps.broker.tap((channel, name, payload) => {
			if (channel === channels.org(orgId) && name === "counts") seen.push(payload as { app: string; view: string; n: number });
		});
		const stop = watchCounts(t.deps.db, t.deps.broker, 10);
		t.deps.broker.publish(`ws:${open}`, "entity.changed", { workspaceId: open, entityId: "x", kind: "studio.showcase", event: "component.set" });
		t.deps.broker.publish(`ws:${open}`, "entity.changed", { workspaceId: open, entityId: "y", kind: "notes.note", event: "component.set" });
		await new Promise((r) => setTimeout(r, 80));
		stop();
		untap();
		expect(seen.every((v) => v.app === "studio")).toBe(true);
		expect(Object.fromEntries(seen.map((v) => [v.view, v.n]))).toEqual({ "": 3, new: 2, review: 1 });
	});
});
