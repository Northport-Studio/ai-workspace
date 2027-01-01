/**
 * The org home (plan O, O2): one call with the project cards and their counts, only over the projects the caller can
 * open; a guest (granted projects only) gets no org-wide tiles; another org's home is a 404; the cards reorder.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { item, object, project, projectMember } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let vic: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrg: string;
let shed: string;
let site: string;
let secret: string;

interface Home {
	guest: boolean;
	projects: { id: string; key: string; position: number; machine: { name: string; online: boolean } | null; counts: Record<string, number> }[];
	shared: { people: number; machines: { total: number } } | null;
	machines: unknown[];
	activity: { ref: string }[];
	needsYou: number;
	members?: { name: string }[];
	templates?: unknown[];
}

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam", "member");
	vic = await t.addMember(alex, orgId, "vic@northport.dev", "Vic", "viewer");
	outsider = await t.signUp("out@elsewhere.dev", "Out");
	otherOrg = await t.createOrg(outsider, "Elsewhere");
	const box = await t.addRunner(orgId, { name: "studio-mac" });
	shed = await t.addWorkspace(orgId, alex, { slug: "shed", name: "Shed", key: "SHED", runnerId: box });
	site = await t.addWorkspace(orgId, alex, { slug: "site", name: "Site", key: "SITE", orgAccess: "none" });
	secret = await t.addWorkspace(orgId, alex, { slug: "secret", name: "Secret", key: "SEC", orgAccess: "none" });
	await db.insert(projectMember).values({ workspaceId: site, userId: vic.id, role: "viewer" });
	await db.insert(item).values([
		{ orgId, projectId: shed, number: 1, title: "Fix login", kind: "task", derivedStatus: "needs_you" },
		{ orgId, projectId: shed, number: 2, title: "Ship it", kind: "task", derivedStatus: "done" },
		{ orgId, projectId: secret, number: 1, title: "Hidden", kind: "task", derivedStatus: "needs_you" },
	] as never);
	await db.insert(object).values({ orgId, projectId: shed, kind: "doc", refId: "doc-1", title: "Plan" });
});
afterAll(() => t.close());

describe("GET /orgs/{org}/home", () => {
	test("a member sees the projects open to them with their counts, and the org-wide tiles", async () => {
		const home = await body<Home>(sam.get(`/v1/orgs/${orgId}/home`));
		expect(home.guest).toBe(false);
		expect(home.projects.map((p) => p.key)).toEqual(["SHED"]);
		const card = home.projects[0]!;
		expect(card.counts).toMatchObject({ openItems: 1, needsYou: 1, docs: 1 });
		expect(card.machine).toMatchObject({ name: "studio-mac", online: false });
		expect(home.needsYou).toBe(1);
		expect(home.shared?.people).toBe(3);
		expect(home.machines).toHaveLength(1);
		// Only an admin may wake or set up the org's own machine (wave 19: the card's Wake).
		expect(home.machines[0]).toMatchObject({ name: "studio-mac", canManage: false });
		expect(home.activity.map((a) => a.ref)).not.toContain("SEC-1");
		// The fuller card counts, the people strip and the templates for New.
		expect(card.counts).toMatchObject({ prototypes: 0, automations: 0, apps: 0, repos: 0 });
		expect(home.members?.map((m) => m.name)).toEqual(expect.arrayContaining(["Alex Kim", "Sam", "Vic"]));
		expect(Array.isArray(home.templates)).toBe(true);
		expect(home.activity[0]).toHaveProperty("id");
	});

	test("an admin sees every project", async () => {
		const home = await body<Home>(alex.get(`/v1/orgs/${orgId}/home`));
		expect(home.projects.map((p) => p.key).sort()).toEqual(["SEC", "SHED", "SITE"]);
		expect(home.needsYou).toBe(2);
		expect(home.machines[0]).toMatchObject({ canManage: true });
	});

	test("a guest sees only the projects granted to them, and no org-wide tiles or machines", async () => {
		// Vic is an org viewer; Shed is open to the org, so first close it to everyone for this check.
		const { db } = t.deps;
		await db.update(project).set({ orgAccess: "none" }).where(eq(project.id, shed));
		const home = await body<Home>(vic.get(`/v1/orgs/${orgId}/home`));
		await db.update(project).set({ orgAccess: "edit" }).where(eq(project.id, shed));
		expect(home.guest).toBe(true);
		expect(home.projects.map((p) => p.key)).toEqual(["SITE"]);
		expect(home.shared).toBeNull();
		expect(home.machines).toEqual([]);
	});

	test("another org's home is a 404, like one that does not exist", async () => {
		const res = await outsider.get(`/v1/orgs/${orgId}/home`);
		expect(res.status).toBe(404);
		expect(((await res.json()) as { code: string }).code).toBe("org_not_found");
		expect((await alex.get(`/v1/orgs/${otherOrg}/home`)).status).toBe(404);
	});
});

describe("PATCH /orgs/{org}/projects/order", () => {
	test("the ids given come first; the rest keep their order after them", async () => {
		const res = await body<{ order: string[] }>(alex.patch(`/v1/orgs/${orgId}/projects/order`, { order: [secret, site] }));
		expect(res.order).toEqual([secret, site, shed]);
		const home = await body<Home>(alex.get(`/v1/orgs/${orgId}/home`));
		expect(home.projects.map((p) => p.key)).toEqual(["SEC", "SITE", "SHED"]);
		expect(home.projects.map((p) => p.position)).toEqual([0, 1, 2]);
	});

	test("a member cannot move projects they cannot open, nor another org's, and does not learn of them", async () => {
		const theirs = await t.addWorkspace(otherOrg, outsider, { slug: "theirs", name: "Theirs", key: "THR" });
		const res = await body<{ order: string[] }>(sam.patch(`/v1/orgs/${orgId}/projects/order`, { order: [shed, theirs] }));
		expect(res.order).toEqual([shed]);
		const home = await body<Home>(alex.get(`/v1/orgs/${orgId}/home`));
		expect(home.projects.map((p) => p.key)).toEqual(["SHED", "SEC", "SITE"]);
	});

	test("a viewer cannot reorder", async () => {
		expect((await vic.patch(`/v1/orgs/${orgId}/projects/order`, { order: [site] })).status).toBe(403);
	});
});
