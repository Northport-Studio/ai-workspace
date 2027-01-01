/** DM23: `.meta` mirrors of the database, written into item bundles on the project's machine. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { MetaWriteFile } from "@yard/shared/protocol";
import { chat, chatMessage, comment, commentThread, container, item, project, remoteRun, secretName } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { MetaMirror, scrubSecrets, writeProjectMeta } from "./meta-mirror.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
let itemId: string;
let containerId: string;
let chatId: string;
const calls: { method: string; params: { workspaceId: string; files: MetaWriteFile[]; now?: boolean; replace?: boolean } }[] = [];

const SECRET_VALUE = "sk_live_9f8e7d6c5b4a39281706";

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@meta.dev");
	orgId = await t.createOrg(owner, "Meta");
	const runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, owner, { slug: "meta", name: "Meta", runnerId, layoutVersion: 2 });
	await t.deps.db.update(project).set({ key: "MET" }).where(eq(project.id, ws));
	const db = t.deps.db;
	const [ctr] = await db.insert(container).values({ workspaceId: ws, slug: "fix-login", title: "Fix login", instructions: "Do it", status: "ready" }).returning();
	containerId = ctr!.id;
	const [row] = await db
		.insert(item)
		.values({ orgId, projectId: ws, number: 4, title: "Fix login", slug: "fix-login", containerId, bundlePath: ".yard/items/MET-4.item", plan: [{ text: "step", status: "pending" }] as never })
		.returning();
	itemId = row!.id;
	// An item without a bundle gets no mirror.
	await db.insert(item).values({ orgId, projectId: ws, number: 5, title: "No bundle" });
	const [c] = await db.insert(chat).values({ workspaceId: ws, containerId, itemId, userId: owner.id }).returning();
	chatId = c!.id;
	await db.insert(chatMessage).values([
		{ chatId, seq: 1, role: "user", userId: owner.id, text: "Please fix the login", meta: { apiKey: SECRET_VALUE } as never },
		{ chatId, seq: 2, role: "agent", text: "Done" },
	]);
	const [th] = await db.insert(commentThread).values({ workspaceId: ws, containerId, anchor: { kind: "block", blockId: "b1" } as never, createdBy: owner.id }).returning();
	await db.insert(comment).values([
		{ threadId: th!.id, userId: owner.id, body: "Looks good" },
		{ threadId: th!.id, userId: owner.id, body: "gone", deletedAt: new Date() },
	]);
	await db.insert(remoteRun).values({ workspaceId: ws, containerId, runnerName: "box-01", needKey: "linux", command: "bun test", state: "passed", exitCode: 0, log: `token=${SECRET_VALUE}` });
	await db.insert(secretName).values({ orgId, projectId: ws, name: "STRIPE_KEY", sealedScope: "org", sealedOwner: orgId, sealedName: "action-secret:STRIPE_KEY" });
	t.deps.links.call = (async (_runner: string, method: string, params: never) => {
		calls.push({ method, params });
		return { written: (params as { files: unknown[] }).files.length, skipped: 0 };
	}) as never;
});
afterAll(() => t.close());

const filesOf = () => calls.flatMap((c) => c.params.files);
const file = (name: string) => filesOf().find((f) => f.file === name)?.data ?? "";

describe("meta mirrors (DM23)", () => {
	test("writes item, state, chat, comments and runs into the bundle, and waits for them", async () => {
		calls.length = 0;
		const res = await writeProjectMeta(t.deps, ws);
		expect(calls.every((c) => c.method === "meta.write" && c.params.now && c.params.replace)).toBe(true);
		const files = filesOf();
		expect(new Set(files.map((f) => f.bundle))).toEqual(new Set([".yard/items/MET-4.item", ".yard/items/MET-5.item"]));
		expect(res.files).toBe(files.length);
		expect(files.filter((f) => f.bundle === ".yard/items/MET-4.item").map((f) => f.file).sort()).toEqual(["chat.jsonl", "comments.jsonl", "item.json", expect.stringMatching(/^runs\/rrn_/), "state.json"] as never);
		const meta = JSON.parse(file("item.json"));
		expect(meta).toMatchObject({ schema: "yard/item@1", id: itemId, key: "MET", n: 4, ref: "MET-4", title: "Fix login" });
		// DM3: the plan is in today's shape.
		expect(meta.plan).toEqual({ v: 1, todos: [{ text: "step", status: "pending" }] });
		const chatLines = file("chat.jsonl").trim().split("\n").map((l) => JSON.parse(l));
		expect(chatLines.map((l) => [l.seq, l.text])).toEqual([
			[1, "Please fix the login"],
			[2, "Done"],
		]);
		const commentLines = file("comments.jsonl").trim().split("\n").map((l) => JSON.parse(l));
		expect(commentLines.map((l) => l.body)).toEqual(["Looks good"]);
		const run = JSON.parse(filesOf().find((f) => f.file.startsWith("runs/"))!.data);
		expect(run).toMatchObject({ schema: "yard/run@1", state: "passed", command: "bun test", machine: "box-01" });
	});

	test("no secrets: sealed names and values never reach a mirror", async () => {
		calls.length = 0;
		await writeProjectMeta(t.deps, ws);
		const all = filesOf().map((f) => f.data).join("\n");
		for (const needle of [SECRET_VALUE, "STRIPE_KEY", "action-secret:", "envelope", "apiKey"]) expect(all).not.toContain(needle);
		expect(scrubSecrets<unknown>({ a: { token: "x", ok: 1 }, list: [{ password: "p" }] })).toEqual({ a: { ok: 1 }, list: [{}] });
	});

	test("MetaMirror follows broker events and rewrites the touched item", async () => {
		const mirror = new MetaMirror(t.deps, 5);
		mirror.start();
		calls.length = 0;
		t.deps.broker.publish(`chat:${chatId}`, "chat.message", { id: "m" });
		await Bun.sleep(5);
		expect(await mirror.flush()).toBeGreaterThanOrEqual(0);
		await Bun.sleep(50);
		expect(filesOf().some((f) => f.bundle === ".yard/items/MET-4.item" && f.file === "chat.jsonl")).toBe(true);
		calls.length = 0;
		mirror.stop();
		t.deps.broker.publish(`project:${ws}`, "item.changed", { projectId: ws, itemId, key: "MET-4", changed: [] });
		await Bun.sleep(30);
		expect(calls).toHaveLength(0);
	});
});
