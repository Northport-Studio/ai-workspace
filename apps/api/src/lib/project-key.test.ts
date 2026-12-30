/** Project keys (plan D, DM7): derived, unique per org under races, and old keys keep resolving after a rename. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { project, projectKeyHistory } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { projectKeyJob } from "./migrate/jobs/project-key.ts";
import { runJob } from "./migrate/run.ts";
import { assignKey, deriveKey, nextFreeKey } from "./project-key.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@keys.dev");
	orgId = await t.createOrg(owner, "Keys");
});
afterAll(() => t.close());

describe("deriveKey", () => {
	test("first letters of the words, or the start of one word", () => {
		expect(deriveKey("Asset library")).toBe("AL");
		expect(deriveKey("Yard")).toBe("YARD");
		expect(deriveKey("Shed")).toBe("SHED");
		expect(deriveKey("the quick brown fox jumps over lazy")).toBe("TQBFJO");
		expect(deriveKey("myProjectName")).toBe("MPN");
		expect(deriveKey("2024 plans")).toBe("PLAN");
		expect(deriveKey("X")).toBe("XX");
		expect(deriveKey("日本")).toBe("PRJ");
	});

	test("a clash gets the lowest free number, within six characters", () => {
		expect(nextFreeKey("AL", new Set())).toBe("AL");
		expect(nextFreeKey("AL", new Set(["AL", "AL2"]))).toBe("AL3");
		expect(nextFreeKey("TQBFJO", new Set(["TQBFJO"]))).toBe("TQBFJ2");
	});
});

describe("keys in an org", () => {
	test("two projects of the same name keyed at once get different keys", async () => {
		const a = await t.addWorkspace(orgId, owner, { slug: "atlas-1", name: "Atlas Maps" });
		const b = await t.addWorkspace(orgId, owner, { slug: "atlas-2", name: "Atlas Maps" });
		const c = await t.addWorkspace(orgId, owner, { slug: "atlas-3", name: "Atlas Maps" });
		const keys = await Promise.all([assignKey(t.deps.db, a), assignKey(t.deps.db, b), assignKey(t.deps.db, c)]);
		expect(new Set(keys).size).toBe(3);
		expect(keys.sort()).toEqual(["AM", "AM2", "AM3"]);
		// Already keyed: the same key again.
		const [stored] = await t.deps.db.select({ key: project.key }).from(project).where(eq(project.id, a));
		expect(await assignKey(t.deps.db, a)).toBe(stored!.key!);
	});

	test("the job keys every keyless project once", async () => {
		const ws = await t.addWorkspace(orgId, owner, { slug: "garden", name: "Garden" });
		expect(await projectKeyJob.scopes(t.deps)).toContain(orgId);
		expect(await runJob(t.deps, projectKeyJob, orgId, "api_t")).toBe("done");
		expect((await t.deps.db.select({ key: project.key }).from(project).where(eq(project.id, ws)))[0]!.key).toBe("GARD");
		expect(await projectKeyJob.scopes(t.deps)).not.toContain(orgId);
	});

	test("a rename keeps the old key resolving, and no other project may take it", async () => {
		const ws = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed" });
		await assignKey(t.deps.db, ws);
		const renamed = await owner.patch(`/v1/projects/${ws}`, { key: "BARN" });
		expect(renamed.status).toBe(200);
		expect(((await renamed.json()) as { key: string }).key).toBe("BARN");
		const history = await t.deps.db.select().from(projectKeyHistory).where(eq(projectKeyHistory.projectId, ws));
		expect(history.map((h) => h.key)).toEqual(["SHED"]);

		const resolved = await owner.get(`/v1/orgs/${orgId}/resolve?kind=project_key&value=SHED`);
		expect(resolved.status).toBe(200);
		expect(((await resolved.json()) as { target: { id: string } }).target.id).toBe(ws);

		const other = await t.addWorkspace(orgId, owner, { slug: "other", name: "Other" });
		const check = await owner.post(`/v1/projects/${other}/key-check`, { key: "shed" });
		expect(await check.json()).toEqual({ ok: false, reason: "taken", suggestion: "SHED2" });
		expect((await owner.patch(`/v1/projects/${other}`, { key: "SHED" })).status).toBe(409);
		expect((await owner.patch(`/v1/projects/${other}`, { key: "bad key" })).status).toBe(400);

		// Taking its own old key back: it leaves the history.
		expect((await owner.patch(`/v1/projects/${ws}`, { key: "SHED" })).status).toBe(200);
		expect((await t.deps.db.select().from(projectKeyHistory).where(eq(projectKeyHistory.projectId, ws))).map((h) => h.key)).toEqual(["BARN"]);
	});
});
