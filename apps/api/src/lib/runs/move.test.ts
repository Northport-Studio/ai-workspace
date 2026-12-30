/** DM34, W46: a chat's run moves between machines; cancel before resuming leaves it; older runners and failover. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chat, chatQueue, machineOrg, machineProject, project, runMove, runner } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { failoverTarget, RunMoves, runLocation } from "./move.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let a: string;
let b: string;
let ws: string;
let chatId: string;
let moves: RunMoves;
const calls: string[] = [];
const events: { state: string; moveId: string }[] = [];
let online: (id: string) => boolean = () => true;
let capable: (id: string) => boolean = () => true;
let gate: Promise<void> = Promise.resolve();

const checkout = { repo: "app", branch: "main", head: "a".repeat(40), wip: "b".repeat(40), dirty: true };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@moves.dev");
	orgId = await t.createOrg(owner, "Moves");
	a = await t.addRunner(orgId, { name: "studio" });
	b = await t.addRunner(orgId, { name: "gpu-box" });
	ws = await t.addWorkspace(orgId, owner, { slug: "moves", name: "Moves", runnerId: a });
	await t.deps.db.insert(machineOrg).values({ machineId: b, orgId, role: "primary" });
	await t.deps.db.insert(machineProject).values({ machineId: b, projectId: ws, keep: true });
	const [ch] = await t.deps.db.insert(chat).values({ workspaceId: ws, containerId: null, userId: owner.id }).returning();
	chatId = ch!.id;
	const name = (id: string) => (id === a ? "A" : "B");
	t.deps.links.isOnline = ((id: string) => online(id)) as never;
	t.deps.links.capabilities = ((id: string) => ({ runMove: capable(id) })) as never;
	t.deps.links.call = (async (id: string, method: string) => {
		calls.push(`${method}@${name(id)}`);
		if (method === "run.checkpoint") {
			await gate;
			return { checkouts: [checkout], session: true, bytes: 100 };
		}
		if (method === "run.restore") return { restored: [{ repo: "app", made: false }], session: true };
		return { ok: true };
	}) as never;
	t.deps.links.openStream = (async (id: string, method: string) => {
		calls.push(`${method}@${name(id)}`);
		let data: (c: unknown) => void = () => {};
		const handle = {
			onData(cb: (c: unknown) => void) {
				data = cb;
				if (method === "run.pack") setTimeout(() => (cb({ type: "data", seq: 0, data: "eA==" }), cb({ type: "end" })), 0);
			},
			onEnd() {},
			write(c: { type?: string }) {
				if (method === "run.unpack" && c.type === "end") setTimeout(() => data({ type: "done", bytes: 1 }), 0);
			},
			close() {},
		};
		return handle;
	}) as never;
	t.deps.broker.tap((channel, event, payload) => {
		if (channel === `project:${ws}` && event === "run.move") events.push(payload as never);
	});
	moves = new RunMoves(t.deps);
});
afterAll(() => t.close());

beforeEach(async () => {
	calls.length = 0;
	events.length = 0;
	online = () => true;
	capable = () => true;
	gate = Promise.resolve();
	await t.deps.db.delete(runMove).where(eq(runMove.chatId, chatId));
	await t.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, chatId));
});

describe("run move (DM34, W46)", () => {
	test("the status bar data: where it runs, and where it could go", async () => {
		const loc = await moves.location({ id: chatId, workspaceId: ws });
		expect(loc).toMatchObject({ runnerId: a, name: "studio", online: true, home: true, moving: null, canMove: true, disabledReason: null });
		expect(loc.targets.map((x) => [x.name, x.current, x.canMove])).toEqual([
			["studio", true, false],
			["gpu-box", false, true],
		]);
	});

	test("checkpoints on A, relays the archive, resumes on B, and the chat runs on B from then on", async () => {
		const row = await moves.start({ id: chatId, workspaceId: ws, containerId: null }, b, { userId: owner.id });
		await moves.settled(chatId);
		expect(calls).toEqual(["run.checkpoint@A", "run.pack@A", "run.unpack@B", "run.restore@B", "run.discard@A", "run.discard@B"]);
		const [done] = await t.deps.db.select().from(runMove).where(eq(runMove.id, row.id));
		expect(done).toMatchObject({ state: "done", fromName: "studio", toName: "gpu-box", wipRef: `refs/yard/wip/chat/${row.id}` });
		expect(done!.repos).toEqual([checkout]);
		expect(events.map((e) => e.state)).toEqual(["requested", "checkpointing", "checkpointing", "transferring", "resuming", "done"]);
		expect(await runLocation(t.deps.db, chatId, a)).toBe(b);
		const loc = await moves.location({ id: chatId, workspaceId: ws });
		expect(loc).toMatchObject({ runnerId: b, home: false, last: { state: "done" } });
	});

	test("Cancel before resuming drops the archive and leaves the run where it was", async () => {
		let open!: () => void;
		gate = new Promise((r) => (open = r));
		await moves.start({ id: chatId, workspaceId: ws, containerId: null }, b, { userId: owner.id });
		await new Promise((r) => setTimeout(r, 20));
		await expect(moves.start({ id: chatId, workspaceId: ws, containerId: null }, b, { userId: owner.id })).rejects.toMatchObject({ code: "run_moving" });
		expect((await moves.location({ id: chatId, workspaceId: ws })).disabledReason).toBe("A move is under way.");
		await moves.cancel(chatId);
		open();
		await moves.settled(chatId);
		expect(calls).toEqual(["run.checkpoint@A", "run.discard@A", "run.discard@B"]);
		expect(events.at(-1)?.state).toBe("cancelled");
		expect(await runLocation(t.deps.db, chatId, a)).toBe(a);
		await expect(moves.cancel(chatId)).rejects.toMatchObject({ code: "no_move" });
	});

	test("a failure leaves the run on A", async () => {
		const call = t.deps.links.call;
		t.deps.links.call = (async (id: string, method: string, ...rest: unknown[]) => {
			if (method === "run.restore") throw new Error("no space left");
			return (call as never as (...a: unknown[]) => unknown)(id, method, ...rest);
		}) as never;
		try {
			const row = await moves.start({ id: chatId, workspaceId: ws, containerId: null }, b, { userId: owner.id });
			await moves.settled(chatId);
			const [failed] = await t.deps.db.select().from(runMove).where(eq(runMove.id, row.id));
			expect(failed).toMatchObject({ state: "failed", error: "no space left" });
			expect(await runLocation(t.deps.db, chatId, a)).toBe(a);
		} finally {
			t.deps.links.call = call;
		}
	});

	test("an older runner: Move is disabled with Update <machine> to move runs", async () => {
		capable = (id) => id !== b;
		const loc = await moves.location({ id: chatId, workspaceId: ws });
		expect(loc.targets.find((x) => x.runnerId === b)).toMatchObject({ canMove: false, disabledReason: "Update gpu-box to move runs" });
		expect(loc).toMatchObject({ canMove: false, disabledReason: "Update gpu-box to move runs" });
		await expect(moves.start({ id: chatId, workspaceId: ws, containerId: null }, b, { userId: owner.id })).rejects.toMatchObject({ status: 409, code: "runner_outdated" });
		await expect(moves.start({ id: chatId, workspaceId: ws, containerId: null }, "rnr_nope", { userId: owner.id })).rejects.toMatchObject({ status: 404 });
	});

	test("failover: A missed heartbeats for 60 s, the project names a fallback, messages wait: the chat moves to B", async () => {
		expect(failoverTarget({ fromId: a, fallback: null, homeId: a, machines: [] })).toBeNull();
		expect(failoverTarget({ fromId: a, fallback: "gpu-box", homeId: a, machines: [{ id: b, name: "gpu-box", online: false }] })).toBeNull();
		online = (id) => id !== a;
		await t.deps.db.update(runner).set({ lastSeenAt: new Date(Date.now() - 90_000) }).where(eq(runner.id, a));
		await t.deps.db.update(project).set({ runs: { fallback: "gpu-box" } }).where(eq(project.id, ws));
		expect(await moves.failoverPass()).toBe(0);
		await t.deps.db.insert(chatQueue).values({ chatId, userId: owner.id, text: "go on" });
		const told: string[] = [];
		const withNotice = new RunMoves(t.deps, async (n) => void told.push(n.title));
		expect(await withNotice.failoverPass()).toBe(1);
		expect(await runLocation(t.deps.db, chatId, a)).toBe(b);
		expect(told).toEqual(["studio stopped answering"]);
		const [row] = await t.deps.db.select().from(runMove).where(eq(runMove.chatId, chatId));
		expect(row).toMatchObject({ reason: "failover", state: "done" });
		// Once moved, B answers: nothing more to do.
		expect(await withNotice.failoverPass()).toBe(0);
		await t.deps.db.update(project).set({ runs: null }).where(eq(project.id, ws));
	});
});
