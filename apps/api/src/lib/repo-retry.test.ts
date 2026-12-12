/**
 * A repository whose clone nobody is running any more (the API restarted under it) used to stay `cloning`, and say
 * "Cloning…" for good: only failed ones were tried again. It is tried again too; one being cloned now is left alone.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { repo, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { SYNC_CALL_MS } from "./repos.ts";

let t: TestApp;
let wsId: string;
let orphan: string;
let running: string;
let failed: string;
let fresh: string;
let alex: TestUser;
const ensured: string[] = [];
/** Ends the clone of `atlas` that is running (it waits until then). */
let finishAtlas: () => void = () => {};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId, { capabilities: { os: "win32", docker: null, driver: "process" } as never });
	wsId = await t.addWorkspace(orgId, alex, { slug: "flip", name: "Flip", runnerId });
	[orphan, running, failed, fresh] = (
		await db
			.insert(repo)
			.values(["dolphin", "engine", "atlas", "pond"].map((slug) => ({ orgId, slug, fullName: `northport/${slug}`, cloneUrl: `https://github.com/northport/${slug}.git` })))
			.returning()
	).map((r) => r.id) as [string, string, string, string];
	await db.insert(workspaceRepo).values([
		// Started before the API's longest wait, and never ended.
		{ workspaceId: wsId, repoId: orphan, status: "cloning", syncingAt: new Date(Date.now() - SYNC_CALL_MS - 10 * 60_000), syncedBy: alex.id },
		// Started a minute ago: someone is cloning it.
		{ workspaceId: wsId, repoId: running, status: "cloning", syncingAt: new Date(Date.now() - 60_000), syncedBy: alex.id },
		// Never started (added while its computer was offline, or seeded): not the timer's to start.
		{ workspaceId: wsId, repoId: fresh, status: "cloning", syncedBy: alex.id },
	]);
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: { slug?: string }) => {
		if (method === "repo.ensure") {
			ensured.push(params.slug ?? "");
			if (params.slug === "atlas") await new Promise<void>((resolve) => (finishAtlas = resolve));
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
		expect((await state(fresh)).syncingAt).toBeNull();
	});
});

describe("Try again (POST …/repos/{id}/retry)", () => {
	const mount = async () => ((await (await alex.get(`/v1/workspaces/${wsId}/repos`)).json()) as { repos: { repo: { id: string }; [k: string]: unknown }[] }).repos.find((r) => r.repo.id === failed)!;

	test("starts the clone of a failed repository at once, and says since when it runs and when it last moved", async () => {
		// Its last clone failed.
		await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: failed, status: "error", error: "git clone made no progress for 10 minutes and was stopped.", errorAt: new Date(), checkedAt: new Date(), syncedBy: alex.id });
		const res = await alex.post(`/v1/workspaces/${wsId}/repos/${failed}/retry`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { state: string; status: string; error: string | null; syncingAt: string | null; progressAt: string | null };
		// Running again, with the last attempt's reason still there to show.
		expect(body).toMatchObject({ state: "fetching", status: "error", error: "git clone made no progress for 10 minutes and was stopped.", progressAt: null });
		expect(Date.now() - Date.parse(body.syncingAt!)).toBeLessThan(10_000);
		t.deps.repos.noteProgress(wsId, "atlas", { phase: "receiving", percent: 40 });
		expect(await mount()).toMatchObject({ progress: { phase: "receiving", percent: 40 }, progressAt: expect.any(String) });
	});

	test("refuses a second one while the first runs, saying how far that one is", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/repos/${failed}/retry`);
		expect(res.status).toBe(409);
		const body = (await res.json()) as { error: { code: string; message: string } } & { code?: string; message?: string };
		expect(JSON.stringify(body)).toContain("repo_sync_running");
		expect(JSON.stringify(body)).toContain("40%");
	});

	test("once it ends, the repository is ready and says nothing of a running clone", async () => {
		finishAtlas();
		for (let i = 0; i < 50 && (await mount()).status !== "ready"; i++) await Bun.sleep(20);
		expect(await mount()).toMatchObject({ status: "ready", state: "ready", error: null, syncingAt: null, progress: null, progressAt: null });
	});
});
