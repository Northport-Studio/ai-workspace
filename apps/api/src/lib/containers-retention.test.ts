import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, notification, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * A workspace deletes its closed projects a set number of days after they were closed (3 for a new workspace, at
 * most 30, or never). Only where its runner is online, so the files go with the rows; open projects are never touched.
 */
let t: TestApp;
let owner: Awaited<ReturnType<TestApp["signUp"]>>;
let orgId: string;
let runnerId: string;
const removed: string[] = [];
let online = true;
const DAY = 24 * 3600_000;

async function space(slug: string, days: number | null, runner = runnerId) {
	return (await t.deps.db.insert(workspace).values({ orgId, slug, name: slug, status: "ready", runnerId: runner, createdBy: owner.id, closedProjectRetentionDays: days }).returning())[0]!;
}
async function project(wsId: string, slug: string, closedDaysAgo: number | null) {
	const closedAt = closedDaysAgo === null ? null : new Date(Date.now() - closedDaysAgo * DAY);
	return (await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "ready", createdBy: owner.id, closedAt }).returning())[0]!;
}
const gone = async (id: string) => !!(await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!.deletedAt;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("retention@northport.dev", "Owner");
	orgId = ((await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	runnerId = (await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.23.0" }).returning())[0]!.id;
	t.deps.links.isOnline = (id: string) => online && id === runnerId;
	t.deps.links.call = (async (_runner: string, method: string, params: { slug?: string }) => {
		if (method === "container.remove") removed.push(params.slug ?? "");
		return {};
	}) as typeof t.deps.links.call;
}, 60_000);
afterAll(() => t.close());

describe("closed projects are deleted after the workspace's retention", () => {
	test("a new workspace keeps closed projects 3 days", async () => {
		const [row] = await t.deps.db.insert(workspace).values({ orgId, slug: "fresh", name: "Fresh", status: "ready", createdBy: owner.id }).returning();
		expect(row!.closedProjectRetentionDays).toBe(3);
	});

	test("the setting takes 1 to 30 days, or null for never", async () => {
		const ws = await space("settings", 3);
		const patch = (value: unknown) => owner.patch(`/v1/workspaces/${ws.id}`, { closedProjectRetentionDays: value });
		expect(((await (await patch(30)).json()) as { closedProjectRetentionDays: number }).closedProjectRetentionDays).toBe(30);
		expect(((await (await patch(null)).json()) as { closedProjectRetentionDays: number | null }).closedProjectRetentionDays).toBeNull();
		for (const bad of [0, 31, 2.5]) expect((await patch(bad)).status).toBe(400);
	});

	test("projects closed longer ago than the retention go; newer, open and never-kept ones stay", async () => {
		const ws = await space("three", 3);
		const old = await project(ws.id, "old", 4);
		const recent = await project(ws.id, "recent", 1);
		const open = await project(ws.id, "open", null);
		const keepAll = await space("keep", null);
		const ancient = await project(keepAll.id, "ancient", 300);

		expect(await t.deps.containers.sweepRetention()).toBe(1);
		expect(removed).toContain("old");
		expect(await gone(old.id)).toBe(true);
		expect(await gone(recent.id)).toBe(false);
		expect(await gone(open.id)).toBe(false);
		expect(await gone(ancient.id)).toBe(false);
		// Three days on, the recent one is due too.
		expect(await t.deps.containers.sweepRetention(new Date(Date.now() + 3 * DAY))).toBe(1);
		expect(await gone(recent.id)).toBe(true);
	});

	test("nothing goes while the runner is offline; it is caught up once it is back", async () => {
		const ws = await space("away", 1);
		const due = await project(ws.id, "due", 5);
		online = false;
		expect(await t.deps.containers.sweepRetention()).toBe(0);
		expect(await gone(due.id)).toBe(false);
		online = true;
		expect(await t.deps.containers.sweepRetention()).toBe(1);
		expect(await gone(due.id)).toBe(true);
	});

	test("whoever started it hears a day ahead, once, and not for a project still further off", async () => {
		const ws = await space("warned", 3);
		const soon = await project(ws.id, "soon", 2.5);
		const later = await project(ws.id, "later", 1);
		const told = (id: string) => t.deps.db.select().from(notification).where(eq(notification.subject, `retention:${id}`));
		await t.deps.containers.sweepRetention();
		await t.deps.containers.sweepRetention();
		expect(await told(soon.id)).toMatchObject([{ userId: owner.id, workspaceId: ws.id }]);
		expect(await told(later.id)).toEqual([]);
		expect(await gone(soon.id)).toBe(false);
	});
});
