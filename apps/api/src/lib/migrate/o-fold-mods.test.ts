/**
 * O35: the `o-fold-mods` job marks every install of a folded mod with `folded_into`, adds calendar where plan was,
 * keeps every row and the mods' data, runs before `legacy-archive`, and a second run finds nothing. Undoing the fold
 * takes back exactly what it added.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { modInstall, modKv } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { foldMods } from "../mods/fold.ts";
import { oFoldModsJob } from "./jobs/o-fold-mods.ts";
import { JOBS } from "./registry.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
const installs = (modId: string) => t.deps.db.select().from(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, modId)));

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	owner = await t.signUp("ana@northport.dev", "Ana");
	orgId = await t.createOrg(owner, "Northport");
	ws = await t.addWorkspace(orgId, owner, { slug: "site", name: "Site" });
	await db.insert(modInstall).values([
		{ orgId, modId: "plan", scope: "workspace", scopeId: ws, source: "byyard", version: "1.0.0", enabled: false, installedBy: owner.id },
		{ orgId, modId: "tickets", scope: "org", scopeId: orgId, source: "byyard", version: "1.0.0", enabled: true, installedBy: owner.id },
		{ orgId, modId: "hosting", scope: "workspace", scopeId: ws, source: "byyard", version: "1.0.0", enabled: true, foldedInto: "apps", installedBy: owner.id },
		{ orgId, modId: "studio", scope: "workspace", scopeId: ws, source: "byyard", version: "1.0.0", enabled: true, installedBy: owner.id },
	]);
	await db.insert(modKv).values({ orgId, modId: "tickets", scope: "org", scopeId: orgId, key: "board", value: { columns: 3 } });
});
afterAll(() => t.close());

describe("o-fold-mods", () => {
	test("runs before legacy-archive", () => {
		const names = JOBS.map((j) => j.name);
		expect(names.indexOf("o-fold-mods")).toBeGreaterThan(names.indexOf("mods-rekey"));
		expect(names.indexOf("o-fold-mods")).toBe(names.indexOf("legacy-archive") - 1);
	});

	test("marks each folded mod's installs, adds calendar where plan was, and keeps the data", async () => {
		expect(await oFoldModsJob.scopes(t.deps)).toContain(orgId);
		expect(await runJob(t.deps, oFoldModsJob, orgId, "test")).toBe("done");
		expect((await installs("plan")).map((r) => [r.scope, r.foldedInto]).sort()).toEqual([
			["org", "items"],
			["workspace", "items"],
		]);
		expect((await installs("tickets")).map((r) => [r.scope, r.enabled, r.foldedInto])).toEqual([["org", true, "items"]]);
		expect((await installs("hosting")).map((r) => r.foldedInto)).toEqual(["apps"]);
		expect((await installs("studio")).map((r) => r.foldedInto)).toEqual([null]);
		expect((await installs("calendar")).map((r) => [r.scope, r.enabled]).sort()).toEqual([
			["org", true],
			["workspace", false],
		]);
		const kv = await t.deps.db.select().from(modKv).where(and(eq(modKv.orgId, orgId), eq(modKv.modId, "tickets")));
		expect(kv.map((r) => r.value)).toEqual([{ columns: 3 }]);
	});

	test("a second pass finds nothing and writes nothing", async () => {
		expect(await oFoldModsJob.scopes(t.deps)).not.toContain(orgId);
		const before = (await t.deps.db.select().from(modInstall).where(eq(modInstall.orgId, orgId))).length;
		await oFoldModsJob.run({ deps: t.deps, scopeId: orgId, done: 0, progress: async () => {} });
		expect((await t.deps.db.select().from(modInstall).where(eq(modInstall.orgId, orgId))).length).toBe(before);
	});

	test("undo takes back what the fold added and keeps the rows it found", async () => {
		await foldMods(t.deps.db, orgId, null, { mods: ["plan", "tickets"], undo: true });
		expect((await installs("plan")).map((r) => [r.scope, r.foldedInto])).toEqual([["workspace", null]]);
		expect((await installs("tickets")).map((r) => [r.scope, r.foldedInto])).toEqual([["org", null]]);
		expect(await installs("calendar")).toHaveLength(0);
		// Up again: same as the first run.
		expect(await oFoldModsJob.scopes(t.deps)).toContain(orgId);
		await oFoldModsJob.run({ deps: t.deps, scopeId: orgId, done: 0, progress: async () => {} });
		expect((await installs("plan")).every((r) => r.foldedInto === "items")).toBe(true);
		expect(await installs("calendar")).toHaveLength(2);
	});
});
