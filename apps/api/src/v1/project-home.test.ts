/**
 * The project home (plan O, O6): one call with every card; the org's own automations come along flagged `fromOrg`,
 * another project's do not; "Run locally" points at the caller's own computer; another org's project is a 404.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { app, automation, container, conversation, cycle, docMeta, item, itemRepo, object, objectLink, projectRepo, repo } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { primaryApp, runTargets } from "./project-home.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let outsider: TestUser;
let orgId: string;
let shed: string;
let site: string;
let mac: string;

interface Home {
	project: { key: string; canEdit: boolean; description: string | null; objectId: string; comments: number };
	channel: { name: string } | null;
	usedBy: { key: string }[];
	machine: { name: string } | null;
	storage: { folder: string; yardFolder: string; docs: number };
	members: { name: string; role: string }[];
	items: { count: number; cycle: { name: string; done: number; total: number } | null; rows: { ref: string; assignee: { name: string } | null }[] };
	docs: { count: number; rows: { title: string; author: { name: string } | null }[] };
	prototypes: { count: number; rows: { title: string; madeFor: string | null; author: { name: string } | null }[] };
	worktrees: { repo: string; container: string; branch: string; itemRef: string; pr: { number: number } | null }[];
	repos: { slug: string; defaultBranch: string }[];
	automations: { slug: string; fromOrg: boolean }[];
	apps: { subdomain: string; status: string; uptime: { day: string; percent: number | null }[] }[];
	run: { local: { id: string } | null; box: { id: string } | null; app: { subdomain: string } | null };
	activity: { kind: string; title: string; actor: { name: string } | null; from: { key: string } | null }[];
}

const automationRow = async (projectId: string | null, slug: string) => {
	const [o] = await t.deps.db.insert(object).values({ orgId, projectId, kind: "automation", refId: `act_${slug}`, title: slug }).returning();
	await t.deps.db.insert(automation).values({ objectId: o!.id, orgId, projectId, slug, kind: "workflow", trigger: [], spec: {}, path: `.yard/automations/${slug}.flow` } as never);
};

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam", "member");
	outsider = await t.signUp("out@elsewhere.dev", "Out");
	await t.createOrg(outsider, "Elsewhere");
	mac = await t.addRunner(orgId, { name: "alex-mac", kind: "computer", createdBy: alex.id });
	await t.addRunner(orgId, { name: "studio-box", kind: "box", hostingEnabled: true });
	shed = await t.addWorkspace(orgId, alex, { slug: "shed", name: "Shed", key: "SHED", runnerId: mac });
	site = await t.addWorkspace(orgId, alex, { slug: "site", name: "Site", key: "SITE" });

	const today = new Date().toISOString().slice(0, 10);
	const [cyc] = await db.insert(cycle).values({ workspaceId: shed, name: "Cycle 4", startsOn: today, endsOn: today, createdBy: alex.id }).returning();
	const [one] = await db
		.insert(item)
		.values([
			{ orgId, projectId: shed, number: 1, title: "Fix login", kind: "task", derivedStatus: "needs_you", milestoneId: cyc!.id, assigneeUserId: sam.id },
			{ orgId, projectId: shed, number: 2, title: "Ship it", kind: "task", derivedStatus: "done", milestoneId: cyc!.id },
			{ orgId, projectId: site, number: 1, title: "Elsewhere", kind: "task", derivedStatus: "queued" },
		] as never)
		.returning();
	const [plan, remap, other] = await db
		.insert(object)
		.values([
			{ orgId, projectId: shed, kind: "doc", refId: ".yard/docs/plan.ydoc", path: ".yard/docs/plan.ydoc", title: "Plan" },
			{ orgId, projectId: shed, kind: "prototype", refId: ".yard/prototypes/remap.yproto", path: ".yard/prototypes/remap.yproto", title: "Remap" },
			{ orgId, projectId: site, kind: "doc", refId: ".yard/docs/other.ydoc", path: ".yard/docs/other.ydoc", title: "Other" },
		])
		.returning();
	await db.insert(docMeta).values({ workspaceId: shed, docId: "doc_plan", title: "Plan", bundle: ".yard/docs/plan.ydoc", updatedBy: sam.id });
	// The prototype was made for SHED-1; Site's doc mentions Shed's plan.
	const [itemObj] = await db.insert(object).values({ orgId, projectId: shed, kind: "item", refId: one!.id, title: "Fix login" }).returning();
	await db.insert(objectLink).values([
		{ orgId, fromObjectId: remap!.id, toObjectId: itemObj!.id, relation: "made_by", createdBy: alex.id },
		{ orgId, fromObjectId: other!.id, toObjectId: plan!.id, relation: "mentions", createdBy: alex.id },
	]);
	await db.insert(conversation).values({ orgId, workspaceId: shed, kind: "channel", visibility: "project", name: "shed", createdBy: alex.id });
	const [r] = await db.insert(repo).values({ orgId, slug: "shed-web", fullName: "northport/shed-web", cloneUrl: "https://github.com/northport/shed-web.git", description: "A cosy farming game" }).returning();
	const [ctr] = await db.insert(container).values({ workspaceId: shed, slug: "fix-login", title: "Fix login", instructions: "x", status: "ready", createdBy: alex.id }).returning();
	await db.insert(projectRepo).values([{ workspaceId: shed, repoId: r!.id } as never, { workspaceId: site, repoId: r!.id } as never]);
	await db.insert(itemRepo).values({ containerId: ctr!.id, itemId: one!.id, repoId: r!.id, mode: "worktree", branch: "shed-1-fix-login", base: "origin/main", prNumber: 12, prState: "open", stats: { additions: 1, deletions: 0, commits: 2, dirty: 0, pushed: true, unpushed: 0, aheadBase: 2 } });

	await automationRow(shed, "nightly-build");
	await automationRow(null, "org-digest");
	await automationRow(site, "site-only");

	const [appObj] = await db.insert(object).values({ orgId, projectId: shed, kind: "app", refId: ".yard/apps/shed.app", path: ".yard/apps/shed.app", title: "Shed demo" }).returning();
	await db.insert(app).values({ objectId: appObj!.id, orgId, projectId: shed, subdomain: "shed", runsOn: mac, status: "stopped" });
});
afterAll(() => t.close());

describe("GET /projects/{project}/home", () => {
	test("every card in one call", async () => {
		const home = await body<Home>(sam.get(`/v1/projects/${shed}/home`));
		expect(home.project).toMatchObject({ key: "SHED", canEdit: true });
		expect(home.machine).toMatchObject({ name: "alex-mac" });
		expect(home.storage).toMatchObject({ folder: "shed/", yardFolder: "shed/.yard/", docs: 1 });
		expect(home.members[0]).toMatchObject({ name: "Alex Kim", role: "owner" });
		expect(home.items.count).toBe(1);
		expect(home.items.cycle).toMatchObject({ name: "Cycle 4", done: 1, total: 2 });
		expect(home.items.rows).toEqual([expect.objectContaining({ ref: "SHED-1", assignee: expect.objectContaining({ name: "Sam" }) })]);
		expect(home.docs.rows.map((d) => d.title)).toEqual(["Plan"]);
		expect(home.prototypes.count).toBe(1);
		expect(home.repos).toEqual([expect.objectContaining({ slug: "shed-web", defaultBranch: "main" })]);
		expect(home.worktrees).toEqual([expect.objectContaining({ repo: "shed-web", container: "fix-login", branch: "shed-1-fix-login", itemRef: "SHED-1", pr: expect.objectContaining({ number: 12 }) })]);
		expect(home.apps).toEqual([expect.objectContaining({ subdomain: "shed", status: "stopped" })]);
		expect(home.run.app).toMatchObject({ subdomain: "shed" });
		expect(home.activity.some((a) => a.title === "Other" || a.title === "Elsewhere")).toBe(false);
	});

	test("the head: the repo's description, the channel, who else uses the repo, the project's own object for comments", async () => {
		const home = await body<Home>(alex.get(`/v1/projects/${shed}/home`));
		expect(home.project).toMatchObject({ description: "A cosy farming game", comments: 0 });
		expect(home.channel).toMatchObject({ name: "shed" });
		expect(home.usedBy.map((u) => u.key)).toEqual(["SITE"]);
		// Made once: a second visit gets the same object.
		const again = await body<Home>(sam.get(`/v1/projects/${shed}/home`));
		expect(again.project.objectId).toBe(home.project.objectId);
	});

	test("docs and prototypes carry their author and item; apps their uptime; a mention from another project shows its key", async () => {
		const home = await body<Home>(alex.get(`/v1/projects/${shed}/home`));
		expect(home.docs.rows[0]).toMatchObject({ title: "Plan", author: { name: "Sam" } });
		expect(home.prototypes.rows[0]).toMatchObject({ title: "Remap", madeFor: "SHED-1", author: { name: "Alex Kim" } });
		expect(home.apps[0]!.uptime).toHaveLength(14);
		expect(home.activity.find((a) => a.kind === "link")).toMatchObject({ title: "Plan", from: { key: "SITE" }, actor: { name: "Alex Kim" } });
	});

	test("the org's own automations are flagged; another project's are not there", async () => {
		const home = await body<Home>(sam.get(`/v1/projects/${shed}/home`));
		expect(home.automations.map((a) => [a.slug, a.fromOrg])).toEqual([
			["nightly-build", false],
			["org-digest", true],
		]);
	});

	test("Run locally points at the caller's own computer; Run on box at the org's hosting box", async () => {
		const mine = await body<Home>(alex.get(`/v1/projects/${shed}/home`));
		expect(mine.run.local?.id).toBe(mac);
		expect(mine.run.box).not.toBeNull();
		const theirs = await body<Home>(sam.get(`/v1/projects/${shed}/home`));
		expect(theirs.run.local).toBeNull();
	});

	test("another org's project is a 404, like one that does not exist", async () => {
		expect((await outsider.get(`/v1/projects/${shed}/home`)).status).toBe(404);
		expect((await outsider.get(`/v1/projects/ws_nope/home`)).status).toBe(404);
	});
});

describe("run targets", () => {
	const m = (id: string, values: Record<string, unknown>) => ({ id, kind: "computer", ownerId: null, createdBy: null, hostingEnabled: false, ...values }) as never;
	test("an online computer of the caller's comes first; a box needs hosting", () => {
		const online = new Set(["b"]);
		const got = runTargets([m("a", { createdBy: "u" }), m("b", { ownerId: "u" }), m("c", { kind: "box" }), m("d", { kind: "box", hostingEnabled: true })], "u", (id) => online.has(id));
		expect(got.local?.id).toBe("b");
		expect(got.box?.id).toBe("d");
	});
	test("the live app is the one run", () => {
		const a = (id: string, status: string) => ({ id, status }) as never;
		expect(primaryApp([a("x", "stopped"), a("y", "live")])?.id).toBe("y");
		expect(primaryApp([])).toBeNull();
	});
});
