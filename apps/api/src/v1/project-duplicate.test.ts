/**
 * Duplicate project: the copy gets the source's settings, parts, saved views (shared and the caller's own, not other
 * people's), repositories, grants and members in one transaction; items only when asked, and then only open ones.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentAccount, agentAccountProject, item, project, projectMember, projectRepo, repo, savedView, secretName, workspaceRunner } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let outsider: TestUser;
let orgId: string;
let home: string;
let second: string;
let sourceId: string;

const query = { q: "", group: null, sort: null, dir: "asc" as const, columns: [], boardColumns: [] };

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam", "member");
	outsider = await t.signUp("out@elsewhere.dev", "Out");
	await t.createOrg(outsider, "Elsewhere");
	home = await t.addRunner(orgId);
	second = await t.addRunner(orgId, { name: "second" });
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string) => (method === "repo.ensure" ? { defaultBranch: "main", head: "abc123", warning: null } : {})) as never;

	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git" }).returning();
	const [account] = await db.insert(agentAccount).values({ userId: alex.id, provider: "claude", label: "Alex's Claude", status: "active" }).returning();
	const [secret] = await db.insert(secretName).values({ orgId, name: "DEPLOY_TOKEN", sealedScope: "org", sealedOwner: orgId, sealedName: "DEPLOY_TOKEN" }).returning();
	const made = await body<{ project: { id: string } }>(
		alex.post(`/v1/orgs/${orgId}/projects`, { name: "Shed", key: "SHED", colour: "green", runnerId: home, parts: ["items", "docs"], repos: [{ repoId: game!.id, branch: "dev", main: true }], grants: { machines: [second], agentAccounts: [account!.id], secrets: [secret!.id] } }),
	);
	sourceId = made.project.id;
	await db.update(project).set({ autoPush: true, agentTurnLimit: 9, defaultAgent: "claude", appsDomain: "shed.example.com" }).where(eq(project.id, sourceId));
	await db.insert(projectMember).values({ workspaceId: sourceId, userId: sam.id, role: "viewer" });
	await db.insert(savedView).values([
		{ orgId, projectId: sourceId, ownerKind: "project", app: "items", name: "Shared bugs", query },
		{ orgId, projectId: sourceId, ownerKind: "user", userId: alex.id, app: "items", name: "Alex's", query },
		{ orgId, projectId: sourceId, ownerKind: "user", userId: sam.id, app: "items", name: "Sam's", query },
	]);
	await db.insert(item).values([
		{ orgId, projectId: sourceId, number: 1, title: "Open one", kind: "task" },
		{ orgId, projectId: sourceId, number: 2, title: "Done one", kind: "task", status: "done" },
		{ orgId, projectId: sourceId, number: 3, title: "Dropped one", kind: "task", statusOverride: "dropped" },
	]);
	const [parent] = await db.select().from(item).where(eq(item.title, "Open one"));
	await db.insert(item).values({ orgId, projectId: sourceId, number: 4, title: "Child", kind: "task", parentId: parent!.id });
});
afterAll(() => t.close());

describe("Duplicate project", () => {
	test("copies settings, parts, views, repositories, grants and members, without items", async () => {
		const res = await alex.post(`/v1/projects/${sourceId}/duplicate`, { name: "Shed copy" });
		expect(res.status).toBe(200);
		const out = (await res.json()) as { project: { id: string; key: string; colour: string }; parts: string[]; grants: Record<string, number>; items: number; views: number; sourceId: string };
		expect(out.sourceId).toBe(sourceId);
		expect(out.project.key).not.toBe("SHED");
		expect(out.project.colour).toBe("green");
		expect(out.parts).toEqual(["items", "docs"]);
		expect(out.grants).toEqual({ machines: 1, agentAccounts: 1, secrets: 1 });
		expect(out.items).toBe(0);
		expect(out.views).toBe(2);
		const { db } = t.deps;
		const id = out.project.id;
		const [copy] = await db.select().from(project).where(eq(project.id, id));
		expect(copy).toMatchObject({ autoPush: true, agentTurnLimit: 9, defaultAgent: "claude", appsDomain: null, runnerId: home });
		expect((await db.select().from(savedView).where(eq(savedView.projectId, id))).map((v) => v.name).sort()).toEqual(["Alex's", "Shared bugs"]);
		expect(await db.select().from(projectRepo).where(eq(projectRepo.workspaceId, id))).toMatchObject([{ branch: "dev", isMain: true }]);
		expect(await db.select().from(workspaceRunner).where(eq(workspaceRunner.workspaceId, id))).toHaveLength(1);
		expect(await db.select().from(agentAccountProject).where(eq(agentAccountProject.workspaceId, id))).toHaveLength(1);
		expect((await db.select().from(projectMember).where(eq(projectMember.workspaceId, id))).map((m) => [m.userId, m.role]).sort()).toEqual([[alex.id, "editor"], [sam.id, "viewer"]].sort());
		expect(await db.select().from(item).where(eq(item.projectId, id))).toHaveLength(0);
	});

	test("with items: the open ones as planned, under new numbers, parents kept", async () => {
		const out = await body<{ project: { id: string }; items: number }>(alex.post(`/v1/projects/${sourceId}/duplicate`, { name: "Shed with items", items: true }));
		expect(out.items).toBe(2);
		const rows = await t.deps.db.select().from(item).where(eq(item.projectId, out.project.id));
		const byTitle = new Map(rows.map((r) => [r.title, r]));
		expect([...byTitle.keys()].sort()).toEqual(["Child", "Open one"]);
		expect(byTitle.get("Child")!.parentId).toBe(byTitle.get("Open one")!.id);
		expect(rows.map((r) => r.number).sort()).toEqual([1, 2]);
	});

	test("a viewer of the source cannot copy it; an outsider gets 404; a taken key is refused", async () => {
		expect((await sam.post(`/v1/projects/${sourceId}/duplicate`, { name: "Sam's copy" })).status).toBe(403);
		expect((await outsider.post(`/v1/projects/${sourceId}/duplicate`, { name: "Theirs" })).status).toBe(404);
		const res = await alex.post(`/v1/projects/${sourceId}/duplicate`, { name: "Clash", key: "SHED" });
		expect(res.status).toBe(409);
		expect(await t.deps.db.select().from(project).where(eq(project.name, "Clash"))).toHaveLength(0);
	});
});
