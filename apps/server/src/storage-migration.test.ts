/**
 * Workspaces are pinned to the bucket that holds their files: adding or
 * changing an organization's buckets never moves them, and moving one is an
 * explicit copy that loses nothing written while it runs.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeS3, type FakeS3 } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let orgId: string;
let runnerId: string;
let wsId: string;
let oldS3: FakeS3;
let newS3: FakeS3;

type WsStorage = { bucket: { id: string; name: string } | null; migration: { state: string; error: string | null; copied: number } | null; choices: { id: string; name: string }[] };
const storageOf = (ws = wsId) => alex.json<WsStorage>(`/v1/workspaces/${ws}/storage`);
const write = (path: string, content: string) => stack.api.deps.links.call(runnerId, "fs.write", { root: { workspaceId: wsId, scope: "workspace" }, path, content, encoding: "utf8" });
const sync = () => stack.api.deps.links.call(runnerId, "sync.now", { workspaceId: wsId });
const prefix = () => `orgs/${orgId}/workspaces/${wsId}/files/`;

beforeAll(async () => {
	oldS3 = startFakeS3("northport-old");
	newS3 = startFakeS3("northport-new");
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	// The organization's bucket from before the registry (Settings → Storage).
	await alex.json(`/v1/orgs/${orgId}/storage`, { method: "PUT", json: { kind: "r2", endpoint: oldS3.url, bucket: oldS3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
	({ runnerId } = await stack.startRunner(alex, orgId));
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	stack.api.deps.storageMoves.drainMs = 300;
	stack.api.deps.storageMoves.pauseMs = 200;
});
afterAll(async () => {
	await stack.stop();
	oldS3.stop();
	newS3.stop();
});

describe("storage buckets", () => {
	test("a workspace is pinned to its bucket; a new default bucket only takes new workspaces", async () => {
		await write("uploads/plan.txt", "the plan");
		await sync();
		expect(oldS3.text(`${prefix()}uploads/plan.txt`)).toBe("the plan");
		const before = await storageOf();
		expect(before.bucket?.name).toBe("Organization bucket");

		const added = await alex.json<{ id: string }>(`/v1/orgs/${orgId}/storage/buckets`, { json: { name: "EU (Frankfurt)", provider: "s3c", endpoint: newS3.url, bucket: newS3.bucket, accessKeyId: "key", secretAccessKey: "secret", isDefault: true } });
		// The existing workspace stays where its files are.
		expect((await storageOf()).bucket?.id).toBe(before.bucket!.id);
		await write("uploads/second.txt", "still old");
		await sync();
		expect(oldS3.text(`${prefix()}uploads/second.txt`)).toBe("still old");
		expect(newS3.objects.size).toBe(0);
		// A new workspace goes to the new default.
		const fresh = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Fresh", runnerId } })).id;
		expect((await storageOf(fresh)).bucket?.id).toBe(added.id);
		// A bucket that workspaces use cannot be removed.
		expect((await alex.request(`/v1/orgs/${orgId}/storage/buckets/${added.id}`, { method: "DELETE" })).status).toBe(409);
	});

	test("moving a workspace copies its files, keeps what was written meanwhile, and leaves the old copy", async () => {
		const target = (await storageOf()).choices.find((b) => b.name === "EU (Frankfurt)")!;
		const started = await alex.json<WsStorage>(`/v1/workspaces/${wsId}/storage/migrate`, { json: { bucketId: target.id } });
		expect(started.migration?.state).toMatch(/copying|catchup/);
		// Written while the move runs: it must end up in the new bucket.
		await write("uploads/during.txt", "written during the move");
		await until(async () => (await storageOf()).migration?.state === "done", 15_000, "the move to finish");
		expect((await storageOf()).bucket?.id).toBe(target.id);
		await until(() => newS3.text(`${prefix()}uploads/during.txt`) === "written during the move", 10_000, "the runner to sync to the new bucket");
		expect(newS3.text(`${prefix()}uploads/plan.txt`)).toBe("the plan");
		expect(newS3.text(`${prefix()}uploads/second.txt`)).toBe("still old");
		// The old copy is kept.
		expect(oldS3.text(`${prefix()}uploads/plan.txt`)).toBe("the plan");
		// From now on the runner's uploads go to the new bucket.
		await write("uploads/after.txt", "after");
		// A sync the move started may still be running: the next one carries the new file.
		await until(async () => (await sync(), newS3.text(`${prefix()}uploads/after.txt`) === "after"), 10_000, "the new file in the new bucket");
		expect(oldS3.text(`${prefix()}uploads/after.txt`)).toBeUndefined();
	});

	test("a move that fails leaves the workspace on its bucket", async () => {
		const broken = await alex.json<{ id: string }>(`/v1/orgs/${orgId}/storage/buckets`, { json: { name: "Broken", provider: "s3c", endpoint: newS3.url, bucket: "no-such-bucket", accessKeyId: "key", secretAccessKey: "secret" } });
		const before = (await storageOf()).bucket!.id;
		await alex.json(`/v1/workspaces/${wsId}/storage/migrate`, { json: { bucketId: broken.id } });
		await until(async () => (await storageOf()).migration?.state === "failed", 10_000, "the move to fail");
		const now = await storageOf();
		expect(now.bucket?.id).toBe(before);
		expect(now.migration?.error).toContain("answered 404");
	});
});
