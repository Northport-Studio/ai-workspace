/**
 * A repository whose clone nobody is running any more (the API restarted under it) used to stay `cloning`, and say
 * "Cloning…" for good: only failed ones were tried again. It is tried again too; one being cloned now is left alone.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { repo, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { SYNC_CALL_MS } from "./repos.ts";

let t: TestApp;
let wsId: string;
let orphan: string;
let running: string;
const ensured: string[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	const alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId, { capabilities: { os: "win32", docker: null, driver: "process" } as never });
	wsId = await t.addWorkspace(orgId, alex, { slug: "flip", name: "Flip", runnerId });
	[orphan, running] = (
		await db
			.insert(repo)
			.values(["dolphin", "engine"].map((slug) => ({ orgId, slug, fullName: `northport/${slug}`, cloneUrl: `https://github.com/northport/${slug}.git` })))
			.returning()
	).map((r) => r.id) as [string, string];
	await db.insert(workspaceRepo).values([
		// Started before the API's longest wait, and never ended.
		{ workspaceId: wsId, repoId: orphan, status: "cloning", syncingAt: new Date(Date.now() - SYNC_CALL_MS - 10 * 60_000), syncedBy: alex.id },
		// Started a minute ago: someone is cloning it.
		{ workspaceId: wsId, repoId: running, status: "cloning", syncingAt: new Date(Date.now() - 60_000), syncedBy: alex.id },
	]);
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: { slug?: string }) => {
		if (method === "repo.ensure") {
			ensured.push(params.slug ?? "");
			return { defaultBranch: "master", head: "abc123", warning: null };
		}
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("retryFailed", () => {
	test("clones again a repository left `cloning` by a clone nobody runs, and leaves a running one alone", async () => {
		expect(await t.deps.repos.retryFailed()).toBe(1);
		const { db } = t.deps;
		const state = async (repoId: string) => (await db.select().from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, wsId), eq(workspaceRepo.repoId, repoId))))[0]!;
		for (let i = 0; i < 50 && (await state(orphan)).status !== "ready"; i++) await Bun.sleep(20);
		expect(ensured).toEqual(["dolphin"]);
		expect(await state(orphan)).toMatchObject({ status: "ready", head: "abc123", syncingAt: null });
		expect((await state(running)).status).toBe("cloning");
	});
});
