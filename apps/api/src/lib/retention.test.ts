import { afterAll, beforeAll, expect, test } from "bun:test";
import { startFakeS3, type FakeS3 } from "@yard/shared/testing";
import { eq } from "drizzle-orm";
import { chat, chatMessage, container, org, storageBucket, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { presign } from "./s3-presign.ts";
import { keys } from "./storage.ts";

let t: TestApp;
let s3: FakeS3;
const DAY = 24 * 3600_000;

beforeAll(async () => {
	s3 = startFakeS3("yard-test");
	t = await createTestApp();
	const [row] = await t.deps.db.insert(storageBucket).values({ scope: "instance", name: "Test", provider: "s3c", endpoint: s3.url, region: "auto", bucket: "yard-test", accessKeyId: "AKIATEST", isDefault: true, source: "added" }).returning();
	await t.deps.secrets.put("instance", "storage", `bucket:${row!.id}`, "secret");
});
afterAll(async () => {
	s3.stop();
	await t.close();
});

test("archived workspaces and deleted containers go, with their files, once past the organization's retention", async () => {
	const { db, storage, retention } = t.deps;
	const owner = await t.signUp("owner@northport.dev");
	const created = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const other = (await (await owner.post("/v1/orgs", { name: "Keeps forever" })).json()) as { id: string };
	await db.update(org).set({ retentionDays: 30 }).where(eq(org.id, created.id));
	await db.update(org).set({ retentionDays: 0 }).where(eq(org.id, other.id));
	const bucket = (await storage.bucketFor(created.id))!;
	const put = (key: string) => fetch(presign(bucket, { method: "PUT", key, expiresIn: 60 }), { method: "PUT", body: "x" });

	const longAgo = new Date(Date.now() - 45 * DAY);
	const recently = new Date(Date.now() - 5 * DAY);
	const [old] = await db.insert(workspace).values({ orgId: created.id, slug: "old", name: "Old", status: "archived", archivedAt: longAgo }).returning();
	const [recent] = await db.insert(workspace).values({ orgId: created.id, slug: "recent", name: "Recent", status: "archived", archivedAt: recently }).returning();
	const [live] = await db.insert(workspace).values({ orgId: created.id, slug: "live", name: "Live", status: "ready" }).returning();
	const [forever] = await db.insert(workspace).values({ orgId: other.id, slug: "kept", name: "Kept", status: "archived", archivedAt: longAgo }).returning();
	for (const ws of [old!, recent!, live!]) {
		await put(keys.workspace(created.id, ws.id, "files/canvas/a.md"));
		await put(keys.workspace(created.id, ws.id, "files/uploads/b.png"));
	}

	const [deleted] = await db.insert(container).values({ workspaceId: live!.id, slug: "gone", title: "Gone", instructions: "x", status: "done", deletedAt: longAgo }).returning();
	const [kept] = await db.insert(container).values({ workspaceId: live!.id, slug: "here", title: "Here", instructions: "x", status: "draft" }).returning();
	const [log] = await db.insert(chat).values({ workspaceId: live!.id, containerId: deleted!.id }).returning();
	await db.insert(chatMessage).values({ chatId: log!.id, seq: 1, role: "user", text: "hello" });

	expect(await retention.sweep()).toEqual({ workspaces: 1, containers: 1, objects: 2 });

	const left = (await db.select({ id: workspace.id }).from(workspace)).map((w) => w.id).sort();
	expect(left).toEqual([recent!.id, live!.id, forever!.id].sort());
	expect(await storage.list(created.id, keys.workspacePrefix(created.id, old!.id))).toEqual([]);
	expect(await storage.list(created.id, keys.workspacePrefix(created.id, live!.id))).toHaveLength(2);
	expect((await db.select({ id: container.id }).from(container)).map((c) => c.id)).toEqual([kept!.id]);
	// The deleted container's chat log went with it.
	expect(await db.select().from(chatMessage).where(eq(chatMessage.chatId, log!.id))).toEqual([]);
	// Nothing more to do on the next pass.
	expect(await retention.sweep()).toEqual({ workspaces: 0, containers: 0, objects: 0 });
});

test("a prefix that is not one organization's own directory is never deleted", async () => {
	const { storage } = t.deps;
	expect(storage.deletePrefix("org_a", "orgs/")).rejects.toThrow(/unscoped/);
	expect(storage.deletePrefix("org_a", "orgs/org_b/workspaces/ws_1/")).rejects.toThrow(/unscoped/);
	expect(storage.deletePrefix("org_a", "orgs/org_a/workspaces/ws_1")).rejects.toThrow(/unscoped/);
});
