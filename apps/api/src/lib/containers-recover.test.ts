import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chat, chatMessage, container, type StoredBackground, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * What a project says of its agent after an API restart (`chats.recover()`, then `containers.recover()`): it reads as
 * its chats do. A cut-off turn queued to carry on is still `running`, work left running in the box is `background`,
 * and nothing left is `idle`. A project with background work is not merged meanwhile.
 */
let t: TestApp;
let wsId: string;
let userId: string;
let owner: Awaited<ReturnType<TestApp["signUp"]>>;
let n = 0;

const started = new Date(Date.now() - 60_000).toISOString();
const entry = (id: string, turnId: string): StoredBackground => ({ id, turnId, pid: 42, command: `run ${id}`, startedAt: started, state: "running", mode: "implement", userId });
const shell = (turnId: string) => entry(`${turnId}:task:b1`, turnId);
const boxProcess = (turnId: string) => entry(`${turnId}:900`, turnId);

/** A project and its chat, as the rows were when the API went down. */
async function project(values: Partial<typeof container.$inferInsert>, chatValues: Partial<typeof chat.$inferInsert> = {}) {
	const slug = `p${++n}`;
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "ready", agentState: "running", ...values }).returning();
	const [log] = await t.deps.db.insert(chat).values({ workspaceId: wsId, containerId: row!.id, userId, ...(chatValues.turnId ? { nextSeq: 2 } : {}), ...chatValues }).returning();
	// The message a turn starts with says its kind.
	if (log!.turnId) await t.deps.db.insert(chatMessage).values({ chatId: log!.id, seq: 1, role: "user", text: "", meta: { mode: "implement" } } as typeof chatMessage.$inferInsert);
	return row!;
}
const read = async (id: string) => (await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!;
async function restart() {
	await t.deps.chats.recover();
	await t.deps.containers.recover();
}

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("recover@northport.dev", "Owner");
	userId = owner.id;
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	wsId = (await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "studio", name: "Studio", status: "ready", createdBy: owner.id }).returning())[0]!.id;
}, 60_000);
afterAll(() => t.close());

describe("recover", () => {
	test("a project whose turn is queued to carry on is still running", async () => {
		const row = await project({}, { status: "running", turnId: "trn_cut" });
		await restart();
		expect(await t.deps.chats.resumingIn(row.id)).toBe(true);
		expect((await read(row.id)).agentState).toBe("running");
	});

	test("a project whose chats still follow work left in the box is in the background", async () => {
		// The turn had ended, or was cut off with nobody to carry it on: only the detached work is left.
		const was = await project({ agentState: "background" }, { status: "background", background: [boxProcess("trn_old")] });
		const ran = await project({ agentState: "running" }, { status: "running", background: [boxProcess("trn_old2")] });
		await restart();
		expect((await read(was.id)).agentState).toBe("background");
		expect((await read(ran.id)).agentState).toBe("background");
	});

	test("a project with neither is idle", async () => {
		const row = await project({ agentState: "running" }, { status: "idle" });
		const done = await project({ status: "done", agentState: "running" }, { status: "idle", background: [{ ...boxProcess("trn_over"), state: "exited" }] });
		await restart();
		expect((await read(row.id)).agentState).toBe("idle");
		expect((await read(done.id)).agentState).toBe("idle");
	});

	test("a background project whose only work was CLI shells does not stay in the background", async () => {
		// The turn that kept the shells open is carried on: the project is at work again.
		const open = await project({ agentState: "background" }, { status: "background", turnId: "trn_shell", background: [shell("trn_shell")] });
		// No turn behind the shells any more: nothing is left.
		const gone = await project({ agentState: "background" }, { status: "background", background: [shell("trn_gone")] });
		await restart();
		expect((await read(open.id)).agentState).toBe("running");
		expect((await read(gone.id)).agentState).toBe("idle");
	});

	test("a project cut off while it was being set up says it was interrupted", async () => {
		const row = await project({ status: "creating", agentState: "running" }, { status: "idle" });
		await restart();
		const after = await read(row.id);
		expect(after.agentState).toBe("error");
		expect(after.error).toStartWith("Yard restarted while this project was being set up.");
	});

	test("a project that was idle, waiting on an answer or failed is left as it was", async () => {
		const asked = await project({ agentState: "awaiting_input" }, { status: "awaiting_input" });
		const failed = await project({ agentState: "error", error: "It broke." }, { status: "error" });
		await restart();
		expect((await read(asked.id)).agentState).toBe("awaiting_input");
		expect((await read(failed.id)).agentState).toBe("error");
	});
});

describe("merging", () => {
	test("is refused with agent_running while work the agent left in the box still runs", async () => {
		t.deps.githubUsers.actor = async () => ({ token: "t", login: "owner", author: { name: "Owner", email: "recover@northport.dev" } });
		const row = await project({ status: "done", agentState: "background" }, { status: "background", background: [boxProcess("trn_bg")] });
		const res = await owner.post(`/v1/containers/${row.id}/merge`, { method: "merge" });
		expect(res.status).toBe(409);
		expect(await res.json()).toMatchObject({ code: "agent_running" });
	});
});
