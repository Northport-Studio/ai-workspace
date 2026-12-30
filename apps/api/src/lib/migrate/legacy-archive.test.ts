/**
 * DM43: legacy-archive exports leftover and dead rows to `.yard/archive/legacy/` in the project's home, marks each in
 * `legacy_archive` with a copy, deletes nothing, and reports what needs a person; a second run adds nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { canvasSheet, container, dataMigration, goal, legacyArchive, orgStorage, repo, reviewDigest, reviewRead, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { scanProject } from "./jobs/normalize-scan.ts";
import { LEGACY_DIR, legacyArchiveJob } from "./jobs/legacy-archive.ts";
import { JOBS } from "./registry.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
const files = new Map<string, string>();

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	owner = await t.signUp("ana@northport.dev", "Ana");
	orgId = await t.createOrg(owner, "Northport");
	const runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, owner, { slug: "site", name: "Site", runnerId });
	await db.update(workspace).set({ layoutVersion: 2 }).where(eq(workspace.id, ws));
	await db.insert(dataMigration).values({ name: "item-merge", scopeKind: "project", scopeId: ws, state: "done" });
	await db.insert(goal).values({ workspaceId: ws, slug: "launch", title: "Launch", statement: "Ship it", createdBy: owner.id });
	await db.insert(canvasSheet).values({ workspaceId: ws, name: "Old sheet", kind: "canvas" });
	await db.insert(canvasSheet).values({ workspaceId: ws, name: "A tab", kind: "tab" });
	const [ctr] = await db.insert(container).values({ workspaceId: ws, slug: "checkout", title: "Checkout", instructions: "x", status: "ready", createdBy: owner.id }).returning();
	const [r] = await db.insert(repo).values({ orgId, slug: "web", fullName: "northport/web", cloneUrl: "https://github.com/northport/web.git" }).returning();
	await db.insert(reviewDigest).values({ containerId: ctr!.id, repoId: r!.id, base: "origin/main", headSha: "abc" });
	await db.insert(reviewRead).values({ userId: owner.id, containerId: ctr!.id, repoId: r!.id, changeId: "c1", contentHash: "h" });
	await db.insert(orgStorage).values({ orgId, kind: "r2", bucket: "northport-files", endpoint: "https://r2.example" });
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: { path: string; content: string }) => {
		if (method === "fs.write") files.set(params.path, params.content);
		return { ok: true, size: 0 };
	}) as never;
});
afterAll(() => t.close());

describe("legacy-archive", () => {
	test("is registered after the jobs it needs", () => {
		const names = JOBS.map((j) => j.name);
		expect(names.indexOf("legacy-archive")).toBeGreaterThan(names.indexOf("item-merge"));
		expect(names.at(-1)).toBe("legacy-archive");
	});

	test("exports each group, marks every row with a copy, and deletes nothing", async () => {
		expect(await legacyArchiveJob.scopes(t.deps)).toContain(ws);
		expect(await runJob(t.deps, legacyArchiveJob, ws, "test")).toBe("done");
		expect([...files.keys()].sort()).toEqual(["goals.json", "canvas-sheets.json", "review-digests.json", "review-reads.json"].map((f) => `${LEGACY_DIR}/${f}`).sort());
		const goals = JSON.parse(files.get(`${LEGACY_DIR}/goals.json`)!) as { table: string; rows: { title: string }[] };
		expect(goals.table).toBe("goal");
		expect(goals.rows.map((r) => r.title)).toEqual(["Launch"]);
		const sheets = JSON.parse(files.get(`${LEGACY_DIR}/canvas-sheets.json`)!) as { rows: { name: string }[] };
		expect(sheets.rows.map((r) => r.name)).toEqual(["Old sheet"]);

		const marks = await t.deps.db.select().from(legacyArchive).where(eq(legacyArchive.projectId, ws));
		const by = (table: string) => marks.filter((m) => m.tableName === table);
		expect(by("goal")).toHaveLength(1);
		expect(by("goal")[0]).toMatchObject({ reason: "leftover", exportPath: `${LEGACY_DIR}/goals.json` });
		expect(by("canvas_sheet")).toHaveLength(1);
		expect(by("review_digest")[0]!.reason).toBe("dead");
		expect(by("review_read")).toHaveLength(1);
		// The org bucket setting with no bucket row yet: reported, without its key.
		expect(by("org_storage")[0]).toMatchObject({ reason: "leftover", exportPath: null, data: { bucket: "northport-files" } });
		// The rows are where they were.
		const { db } = t.deps;
		expect(await db.select().from(goal).where(eq(goal.workspaceId, ws))).toHaveLength(1);
		expect(await db.select().from(canvasSheet).where(eq(canvasSheet.workspaceId, ws))).toHaveLength(2);
		expect(await db.select().from(reviewDigest)).toHaveLength(1);
		expect(await db.select().from(reviewRead)).toHaveLength(1);
		expect(await db.select().from(orgStorage)).toHaveLength(1);
		// The DM3 scan finds nothing unreadable here, so nothing is marked unreadable.
		expect(await scanProject(db, ws)).toEqual({});
		expect(by("normalize-scan")).toHaveLength(0);
	});

	test("a second run adds no marks", async () => {
		const before = (await t.deps.db.select().from(legacyArchive)).length;
		await t.deps.db.update(dataMigration).set({ state: "pending" }).where(eq(dataMigration.name, "legacy-archive"));
		expect(await runJob(t.deps, legacyArchiveJob, ws, "test")).toBe("done");
		expect((await t.deps.db.select().from(legacyArchive)).length).toBe(before);
	});

	test("a project whose runner is offline is not offered", async () => {
		t.deps.links.isOnline = () => false;
		try {
			expect(await legacyArchiveJob.scopes(t.deps)).toEqual([]);
		} finally {
			t.deps.links.isOnline = () => true;
		}
	});
});
