/**
 * DM42: mod rows are keyed to the project (generated `project_id`) and, for a container-scoped mod, its item. The
 * `mods-rekey` job fills `item_id` on older rows; new rows get it as they are written. A webhook's secret is untouched.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { container, item, modDraft, modInstall, modKv, modWebhook, secret } from "../../db/schema/index.ts";
import { modItemId } from "../mods/catalog.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";
import { modsRekeyJob } from "./jobs/mods-rekey.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let orgId: string;
let ws: string;
let ctr: string;
let itemId: string;
let lone: string;

beforeAll(async () => {
	t = await createTestApp();
	const owner = await t.signUp("owner@mods.dev");
	orgId = await t.createOrg(owner, "Mods");
	ws = await t.addWorkspace(orgId, owner, { slug: "atlas", name: "Atlas" });
	const { db } = t.deps;
	const [c] = await db.insert(container).values({ workspaceId: ws, slug: "build", title: "Build", instructions: "x" }).returning();
	ctr = c!.id;
	const [c2] = await db.insert(container).values({ workspaceId: ws, slug: "lone", title: "Lone", instructions: "x" }).returning();
	lone = c2!.id;
	const [i] = await db.insert(item).values({ orgId, projectId: ws, number: 1, title: "Build", containerId: ctr }).returning();
	itemId = i!.id;
	await db.insert(modInstall).values([
		{ orgId, modId: "checklist", scope: "project", scopeId: ctr, source: "byyard", version: "1" },
		{ orgId, modId: "checklist", scope: "project", scopeId: lone, source: "byyard", version: "1" },
		{ orgId, modId: "jira", scope: "workspace", scopeId: ws, source: "byyard", version: "1" },
	]);
	await db.insert(modKv).values({ orgId, modId: "checklist", scope: "project", scopeId: ctr, key: "k", value: { a: 1 } });
	await db.insert(modWebhook).values({ id: "hook_fixture", orgId, modId: "jira", system: "jira", scope: "workspace", workspaceId: ws, verify: "hmac-sha256" });
	await t.deps.secrets.put("instance", "hook_fixture", "mod-hook:hook_fixture", "whsec_fixture");
}, 60_000);
afterAll(() => t.close());

test("project_id follows the old workspace columns without a job", async () => {
	const { db } = t.deps;
	const installs = await db.select({ scope: modInstall.scope, projectId: modInstall.projectId }).from(modInstall).where(eq(modInstall.orgId, orgId));
	expect(installs.find((r) => r.scope === "workspace")!.projectId).toBe(ws);
	expect(installs.filter((r) => r.scope === "project").every((r) => r.projectId === null)).toBe(true);
	const [hook] = await db.select({ projectId: modWebhook.projectId }).from(modWebhook).where(eq(modWebhook.id, "hook_fixture"));
	expect(hook!.projectId).toBe(ws);
	expect(modDraft.projectId).toBeDefined();
});

test("the job fills item_id for container-scoped rows, leaves the rest, a rerun changes nothing, and the hook secret is kept", async () => {
	const { db } = t.deps;
	const secretsBefore = await db.select().from(secret);
	expect(await runJob(t.deps, modsRekeyJob, orgId, "api_t")).toBe("done");
	const installs = await db.select({ scopeId: modInstall.scopeId, itemId: modInstall.itemId }).from(modInstall).where(eq(modInstall.orgId, orgId));
	expect(Object.fromEntries(installs.map((r) => [r.scopeId, r.itemId]))).toEqual({ [ctr]: itemId, [lone]: null, [ws]: null });
	const [kv] = await db.select({ itemId: modKv.itemId }).from(modKv).where(and(eq(modKv.orgId, orgId), eq(modKv.scopeId, ctr)));
	expect(kv!.itemId).toBe(itemId);
	expect(await runJob(t.deps, modsRekeyJob, orgId, "api_t2")).toBe("skipped");
	expect(await db.select().from(secret)).toEqual(secretsBefore);
	expect(await t.deps.secrets.get("instance", "hook_fixture", "mod-hook:hook_fixture")).toBe("whsec_fixture");
});

test("a new container-scoped row carries its item", async () => {
	const { db } = t.deps;
	await db.insert(modInstall).values({ orgId, modId: "composer", scope: "project", scopeId: ctr, source: "byyard", version: "1", itemId: modItemId("project", ctr) });
	const [row] = await db.select({ itemId: modInstall.itemId }).from(modInstall).where(and(eq(modInstall.modId, "composer"), eq(modInstall.scopeId, ctr)));
	expect(row!.itemId).toBe(itemId);
});
