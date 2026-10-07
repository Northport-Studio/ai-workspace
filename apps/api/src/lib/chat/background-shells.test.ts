import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chat, type StoredBackground, workspace } from "../../db/schema/index.ts";
import type { ChatRow } from "./engine.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";

/**
 * A shell the agent CLI keeps open (`<turnId>:task:<id>`) ends with its turn, however the turn ends. One left behind
 * (the API restarted, the turn hit its usage limit) is dropped, and Stop clears it; work left in the box is kept.
 */
let t: TestApp;
let wsId: string;
let userId: string;
const published: { name: string; payload: unknown }[] = [];

const started = new Date(Date.now() - 60_000).toISOString();
const entry = (id: string, turnId: string): StoredBackground => ({ id, turnId, pid: 42, command: `run ${id}`, startedAt: started, state: "running", mode: "chat", userId });
const shell = (turnId: string, n = 1) => entry(`${turnId}:task:b${n}`, turnId);
const boxProcess = (turnId: string) => entry(`${turnId}:900`, turnId);

async function seed(values: Partial<typeof chat.$inferInsert>): Promise<ChatRow> {
	return (await t.deps.db.insert(chat).values({ workspaceId: wsId, userId, ...values }).returning())[0]!;
}
const read = async (id: string) => (await t.deps.db.select().from(chat).where(eq(chat.id, id)))[0]!;

// biome-ignore lint/suspicious/noExplicitAny: reaching the engine's private turn bookkeeping
const engine = () => t.deps.chats as any;

/** A live turn as the engine keeps it, with only what ending it reads. */
function liveTurn(row: ChatRow, turnId: string, extra: Record<string, unknown> = {}) {
	return {
		turnId,
		chat: row,
		mode: "chat",
		userId,
		agent: null,
		stream: null,
		reconnect: null,
		interrupted: false,
		blocks: [],
		partial: "",
		activity: [],
		subagents: [],
		todos: [],
		queuedPosition: null,
		item: null,
		loadNotice: null,
		holdForUsage: null,
		usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null },
		limits: null,
		startedAt: Date.now(),
		error: null,
		cancelled: false,
		pausedForMove: false,
		finished: false,
		started: true,
		steers: new Map(),
		steering: Promise.resolve(),
		leftRunning: [],
		waitingOnShells: false,
		...extra,
	};
}

beforeAll(async () => {
	t = await createTestApp();
	const owner = await t.signUp("owner@northport.dev", "Owner");
	userId = owner.id;
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	wsId = (await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "studio", name: "Studio", status: "ready", createdBy: owner.id }).returning())[0]!.id;
	const publish = t.deps.broker.publish.bind(t.deps.broker);
	t.deps.broker.publish = (channel, name, payload, except) => {
		published.push({ name, payload });
		publish(channel, name, payload, except);
	};
}, 60_000);
afterAll(() => t.close());

describe("recover", () => {
	test("a turn cut off while running loses its CLI shells; work left in the box keeps the chat in the background", async () => {
		const both = await seed({ status: "running", turnId: "trn_cut", background: [shell("trn_cut"), boxProcess("trn_old")] });
		const only = await seed({ status: "running", turnId: "trn_cut2", background: [shell("trn_cut2")] });
		// Stuck from before the fix: idle, with a shell nobody ends.
		const stuck = await seed({ status: "idle", background: [shell("trn_gone"), { ...boxProcess("trn_gone"), state: "exited" }] });
		const waiting = await seed({ status: "awaiting_input", background: [shell("trn_q")] });
		await t.deps.chats.recover();

		const a = await read(both.id);
		expect(a.background.map((p) => p.id)).toEqual(["trn_old:900"]);
		expect(a.status).toBe("background");
		expect(a.turnId).toBeNull();

		const b = await read(only.id);
		expect(b.background).toEqual([]);
		expect(b.status).toBe("idle");

		const c = await read(stuck.id);
		expect(c.background.map((p) => p.id)).toEqual(["trn_gone:900"]);
		expect(c.status).toBe("idle");

		const d = await read(waiting.id);
		expect(d.background).toEqual([]);
		expect(d.status).toBe("awaiting_input");

		const left = await t.deps.db.select({ background: chat.background }).from(chat);
		expect(left.flatMap((r) => r.background).filter((p) => p.id.includes(":task:"))).toEqual([]);
	});
});

describe("stopBackground", () => {
	test("a shell whose turn is gone is cleared from the list, and everyone is told", async () => {
		const row = await seed({ status: "background", background: [shell("trn_dead")] });
		published.length = 0;
		expect(await t.deps.chats.stopBackground(row, "trn_dead:task:b1", "Owner")).toBe(false);
		const after = await read(row.id);
		expect(after.background).toEqual([]);
		expect(after.status).toBe("idle");
		const told = published.filter((p) => p.name === "chat.background").pop()?.payload as { chatId: string; background: unknown[] };
		expect(told).toMatchObject({ chatId: row.id, background: [] });
	});

	test("a shell of the live turn is still stopped by the CLI", async () => {
		const row = await seed({ status: "background", turnId: "trn_live", background: [shell("trn_live"), shell("trn_stale")] });
		const written: unknown[] = [];
		const turn = liveTurn(row, "trn_live", { stream: { write: (m: unknown) => written.push(m), close() {} } });
		engine().live.set(row.id, turn);
		try {
			expect(await t.deps.chats.stopBackground(row, "trn_live:task:b1", "Owner")).toBe(true);
			expect(written).toEqual([{ type: "stop_task", id: "task:b1" }]);
			expect((await read(row.id)).background.map((p) => p.id)).toEqual(["trn_live:task:b1", "trn_stale:task:b1"]);
			// A shell of an earlier turn of the same chat is not the live turn's: it is cleared.
			expect(await t.deps.chats.stopBackground(row, "trn_stale:task:b1", "Owner")).toBe(false);
			expect((await read(row.id)).background.map((p) => p.id)).toEqual(["trn_live:task:b1"]);
			expect((await read(row.id)).status).toBe("background");
		} finally {
			engine().live.delete(row.id);
		}
	});
});

describe("usage limit", () => {
	test("a turn held for its usage limit leaves none of its CLI shells", async () => {
		const row = await seed({ status: "background", turnId: "trn_lim", background: [shell("trn_lim"), shell("trn_lim", 2), boxProcess("trn_prev")] });
		const turn = liveTurn(row, "trn_lim", { holdForUsage: `${userId}:claude` });
		engine().live.set(row.id, turn);
		await engine().finish(turn, 1);
		const after = await read(row.id);
		expect(after.background.map((p) => p.id)).toEqual(["trn_prev:900"]);
		expect(engine().live.has(row.id)).toBe(false);
	});
});

describe("watchBackground", () => {
	test("when the runner comes back, a chat with no live turn loses its CLI shells", async () => {
		const row = await seed({ status: "background", background: [shell("trn_lost")] });
		await engine().watchBackground([wsId]);
		const after = await read(row.id);
		expect(after.background).toEqual([]);
		expect(after.status).toBe("idle");
	});

	test("a chat with a live turn keeps its shells", async () => {
		const row = await seed({ status: "background", turnId: "trn_on", background: [shell("trn_on")] });
		engine().live.set(row.id, liveTurn(row, "trn_on"));
		try {
			await engine().watchBackground([wsId]);
			expect((await read(row.id)).background.map((p) => p.id)).toEqual(["trn_on:task:b1"]);
		} finally {
			engine().live.delete(row.id);
		}
	});
});
