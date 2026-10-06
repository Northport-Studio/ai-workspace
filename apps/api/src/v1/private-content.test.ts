/**
 * Private content: an org can turn it on only when its runner enforces it (private, pinned, reachable directly), its
 * files do not go to Yard's bucket and the Yard GitHub App is installed. Once on, the API refuses the routes that would
 * relay a workspace's content, and new workspaces go only on runners that qualify.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { githubInstallation, runner, storageBucket, workspace } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let admin: TestUser;
let member: TestUser;
let orgId: string;
let runnerId: string;
let wsId: string;

const turnOn = () => admin.put(`/v1/orgs/${orgId}/private`, { enabled: true });
async function refusal(): Promise<string> {
	const res = await turnOn();
	expect(res.status).toBe(409);
	return (await body(res)).code;
}
const setRunner = (values: Partial<typeof runner.$inferInsert>) => t.deps.db.update(runner).set(values).where(eq(runner.id, runnerId));

beforeAll(async () => {
	t = await createTestApp();
	admin = await t.signUp("alex@northport.dev", "Alex Kim");
	member = await t.signUp("hannah@northport.dev", "Hannah Lee");
	orgId = (await body(await admin.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await body(await admin.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
	await member.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [row] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "vault-01", tokenHash: "private-test-hash" }).returning();
	runnerId = row!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, runnerId, slug: "vault", name: "Vault", status: "ready" }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

describe("turning private content on", () => {
	test("is refused until every requirement is met, one reason at a time", async () => {
		// The runner has not said it is private.
		expect(await refusal()).toBe("no_private_runner");
		await setRunner({ privateContent: true });
		expect(await refusal()).toBe("runner_unpinned");
		await setRunner({ devicePublicKey: "device-key", devicePinnedAt: new Date() });
		expect(await refusal()).toBe("runner_no_direct");
		await setRunner({ directUrl: "https://vault.northport.dev", directStatus: "unverified" });
		expect(await refusal()).toBe("runner_no_direct");
		await setRunner({ directStatus: "ok" });

		// Files would go to the host's bucket.
		const [shared] = await t.deps.db.insert(storageBucket).values({ scope: "instance", name: "Yard (EU)", provider: "s3c", bucket: "yard-platform", isDefault: true }).returning();
		expect(await refusal()).toBe("platform_bucket");
		await t.deps.db.update(storageBucket).set({ acceptsNew: false }).where(eq(storageBucket.id, shared!.id));
		// A workspace already in it counts too.
		await t.deps.db.update(workspace).set({ storageBucketId: shared!.id }).where(eq(workspace.id, wsId));
		expect(await refusal()).toBe("platform_bucket");
		await t.deps.db.update(workspace).set({ storageBucketId: null }).where(eq(workspace.id, wsId));

		expect(await refusal()).toBe("github_app_missing");
		await t.deps.db.insert(githubInstallation).values({ orgId, installationId: 4242, accountLogin: "northport" });

		// What the check page shows says the same, and a member cannot see or change it.
		expect((await body(await admin.get(`/v1/orgs/${orgId}/private`))).ok).toBe(true);
		expect((await member.put(`/v1/orgs/${orgId}/private`, { enabled: true })).status).toBe(403);

		const on = await turnOn();
		expect(on.status).toBe(200);
		expect((await body(on)).privateContent).toBe(true);
	});

	test("content routes answer 409 private_runner for a private workspace", async () => {
		const paths = [
			`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=notes.md`,
			`/v1/workspaces/${wsId}/fs/files?scope=workspace`,
			`/v1/workspaces/${wsId}/fs/grep?scope=workspace&q=secret`,
			`/v1/workspaces/${wsId}/git/diff?scope=workspace&target=uncommitted`,
			`/v1/workspaces/${wsId}/conflicts/cfl_x`,
			`/v1/workspaces/${wsId}/conflicts/cfl_x/file?side=ours`,
			`/v1/workspaces/${wsId}/file?path=uploads/a.png`,
		];
		for (const path of paths) {
			const res = await admin.get(path);
			expect({ path, status: res.status, code: (await body(res)).code }).toEqual({ path, status: 409, code: "private_runner" });
		}
		const write = await admin.put(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=notes.md`, { content: "hello" });
		expect(write.status).toBe(409);
		// Moving it between buckets would copy every file through the API.
		const move = await admin.post(`/v1/workspaces/${wsId}/storage/migrate`, { bucketId: "bkt_elsewhere" });
		expect({ status: move.status, code: (await body(move)).code }).toEqual({ status: 409, code: "private_runner" });
	});

	test("new workspaces go only on runners that qualify", async () => {
		const [plain] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "build-01", tokenHash: "plain-test-hash" }).returning();
		const res = await admin.post(`/v1/orgs/${orgId}/workspaces`, { name: "Leaky", runnerId: plain!.id });
		expect(res.status).toBe(409);
		expect((await body(res)).code).toBe("runner_not_private");
	});

	test("turning it off is always allowed", async () => {
		const off = await admin.put(`/v1/orgs/${orgId}/private`, { enabled: false });
		expect((await body(off)).privateContent).toBe(false);
		// And the content routes are back to their usual answer (the runner is offline here).
		expect((await body(await admin.get(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=notes.md`))).code).toBe("runner_offline");
	});
});
