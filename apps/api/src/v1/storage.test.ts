import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeS3, type FakeS3 } from "@yard/shared/testing";
import { eq } from "drizzle-orm";
import { storageBucket, storageMigration, workspace } from "../db/schema/index.ts";
import { keys } from "../lib/storage.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let s3: FakeS3;
let owner: TestUser;
let member: TestUser;
let orgId: string;

beforeAll(async () => {
	t = await createTestApp();
	s3 = startFakeS3("northport-yard");
	owner = await t.signUp("owner@northport.dev");
	orgId = (await body(await owner.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
	member = await t.signUp("member@northport.dev");
	await member.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`);
});
afterAll(async () => {
	s3.stop();
	await t.close();
});

describe("org storage", () => {
	test("with no bucket anywhere, storage is reported as not usable", async () => {
		expect(await body(await owner.get(`/v1/orgs/${orgId}/storage`))).toMatchObject({ kind: "managed", usable: false, hasSecret: false });
		expect(await t.deps.storage.sign(orgId, "PUT", keys.workspace(orgId, "ws_1", "manifest.json"))).toBeNull();
		expect(await body(await owner.post(`/v1/orgs/${orgId}/storage/test`))).toMatchObject({ ok: false, step: "configure" });
	});

	test("an org's own bucket is saved without ever returning or storing the secret in the clear", async () => {
		const incomplete = await owner.put(`/v1/orgs/${orgId}/storage`, { kind: "r2", bucket: "northport-yard", accessKeyId: "AKIAEXAMPLE" });
		expect(incomplete.status).toBe(400);

		const saved = await owner.put(`/v1/orgs/${orgId}/storage`, { kind: "r2", endpoint: s3.url, region: "auto", bucket: "northport-yard", accessKeyId: "AKIAEXAMPLE", secretAccessKey: "super-secret-key-value" });
		expect(saved.status).toBe(200);
		const described = await body(saved);
		expect(described).toMatchObject({ kind: "r2", bucket: "northport-yard", hasSecret: true, usable: true });
		expect(JSON.stringify(described)).not.toContain("super-secret-key-value");
		const rows = [...(await t.deps.db.query.orgStorage.findMany()), ...(await t.deps.db.query.secret.findMany())];
		expect(JSON.stringify(rows)).not.toContain("super-secret-key-value");

		// Changing the bucket name keeps the stored secret.
		expect((await owner.put(`/v1/orgs/${orgId}/storage`, { kind: "r2", endpoint: s3.url, bucket: "northport-yard", accessKeyId: "AKIAEXAMPLE" })).status).toBe(200);
		expect((await body(await owner.get(`/v1/orgs/${orgId}/storage`))).hasSecret).toBe(true);
	});

	test("the connection test writes, reads and deletes a probe; signed URLs work against the bucket", async () => {
		expect(await body(await owner.post(`/v1/orgs/${orgId}/storage/test`))).toMatchObject({ ok: true, step: null });
		expect([...s3.objects.keys()]).toEqual([]);

		const key = keys.workspace(orgId, "ws_1", "files/canvas/note.md");
		const put = await t.deps.storage.sign(orgId, "PUT", key);
		expect((await fetch(put!, { method: "PUT", body: "hello" })).status).toBe(200);
		const get = await t.deps.storage.sign(orgId, "GET", key);
		expect(await (await fetch(get!)).text()).toBe("hello");
		expect(key).toBe(`orgs/${orgId}/workspaces/ws_1/files/canvas/note.md`);
	});

	test("a wrong bucket is reported with the failing step", async () => {
		await owner.put(`/v1/orgs/${orgId}/storage`, { kind: "r2", endpoint: s3.url, bucket: "does-not-exist", accessKeyId: "AKIAEXAMPLE" });
		expect(await body(await owner.post(`/v1/orgs/${orgId}/storage/test`))).toMatchObject({ ok: false, step: "write" });
	});

	test("members and other orgs cannot read or change storage settings", async () => {
		expect((await member.get(`/v1/orgs/${orgId}/storage`)).status).toBe(403);
		expect((await member.put(`/v1/orgs/${orgId}/storage`, { kind: "managed" })).status).toBe(403);
		const outsider = await t.signUp("outsider@elsewhere.dev");
		expect((await outsider.get(`/v1/orgs/${orgId}/storage`)).status).toBe(404);
	});

	test("switching back to managed forgets the secret", async () => {
		expect((await owner.put(`/v1/orgs/${orgId}/storage`, { kind: "managed" })).status).toBe(200);
		expect(await body(await owner.get(`/v1/orgs/${orgId}/storage`))).toMatchObject({ kind: "managed", hasSecret: false, usable: false });
	});
});

describe("S3_* is account content only", () => {
	test("it never holds workspace files, and a bucket imported from it earlier is dropped", async () => {
		const app = await createTestApp({ S3_ENDPOINT: s3.url, S3_BUCKET: "northport-yard", S3_ACCESS_KEY_ID: "AKIATEST", S3_SECRET_ACCESS_KEY: "secret" });
		try {
			const { db, storage, secrets } = app.deps;
			const user = await app.signUp("env@northport.dev");
			const org = (await body(await user.post("/v1/orgs", { name: "Env Org" }))).id as string;
			expect(await db.select().from(storageBucket)).toHaveLength(0);
			expect(await storage.bucketFor(org)).toBeNull();
			expect(await storage.sign(org, "PUT", keys.workspace(org, "ws_1", "manifest.json"))).toBeNull();
			expect(storage.signAccount("PUT", keys.account("users", "usr_1", "avatar.png"))).toStartWith("http");

			const [env] = await db.insert(storageBucket).values({ scope: "instance", name: "Default", provider: "s3c", endpoint: s3.url, bucket: "northport-yard", isDefault: true, source: "env" }).returning();
			const [added] = await db.insert(storageBucket).values({ scope: "instance", name: "Admin", provider: "s3c", endpoint: s3.url, bucket: "northport-yard", accessKeyId: "AKIATEST", isDefault: false, source: "added" }).returning();
			await secrets.put("instance", "storage", `bucket:${added!.id}`, "secret");
			const [ws] = await db.insert(workspace).values({ orgId: org, slug: "w", name: "W", storageBucketId: env!.id }).returning();
			const [move] = await db.insert(storageMigration).values({ workspaceId: ws!.id, fromBucketId: env!.id, toBucketId: added!.id, state: "copying" }).returning();

			await storage.importLegacy();

			expect(await db.select().from(storageBucket).where(eq(storageBucket.id, env!.id))).toHaveLength(0);
			expect((await db.select().from(workspace).where(eq(workspace.id, ws!.id)))[0]!.storageBucketId).toBe(added!.id);
			expect((await db.select().from(storageMigration).where(eq(storageMigration.id, move!.id)))[0]!.state).toBe("failed");
		} finally {
			await app.close();
		}
	});
});
