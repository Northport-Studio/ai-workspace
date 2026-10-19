import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { ProjectProgress } from "@yard/shared";
import { chat, container, type StoredBackground, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * Stop on a project whose turn has ended but whose chat still follows work the agent left in the box (a wait loop
 * that never ends): it reads as working, and Stop, from the chat or the project, ends that. The stage goes back to
 * draft, or to done when the progress file says the work is finished.
 */
let t: TestApp;
let wsId: string;
let userId: string;
let owner: Awaited<ReturnType<TestApp["signUp"]>>;
let n = 0;

const leftRunning = (turnId: string): StoredBackground => ({ id: `${turnId}:900`, turnId, pid: 900, command: 'until ! pgrep -f "bun run check"; do sleep 5; done', startedAt: new Date(Date.now() - 3_600_000).toISOString(), state: "running", mode: "implement", userId });

const progress = (state: ProjectProgress["state"], marks: ("done" | "pending")[]): ProjectProgress => ({
	state,
	currentPhase: null,
	updated: null,
	lastAction: null,
	phases: [{ title: null, steps: marks.map((status, i) => ({ n: i + 1, text: `Step ${i + 1}`, status, note: null, commit: null })) }],
});

/** A working project whose turn has ended, its chat in the background on a process left in the box. */
async function waiting(filed: ProjectProgress | null) {
	const slug = `s${++n}`;
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "ready", agentState: "background", startedBy: userId, progress: filed }).returning();
	const [log] = await t.deps.db.insert(chat).values({ workspaceId: wsId, containerId: row!.id, userId, status: "background", background: [leftRunning(`trn_${slug}`)] }).returning();
	return { ctr: row!, chat: log! };
}
const readCtr = async (id: string) => (await t.deps.db.select().from(container).where(eq(container.id, id)))[0]!;
const readChat = async (id: string) => (await t.deps.db.select().from(chat).where(eq(chat.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("stop@northport.dev", "Owner");
	userId = owner.id;
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	wsId = (await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "studio", name: "Studio", status: "ready", createdBy: owner.id }).returning())[0]!.id;
}, 60_000);
afterAll(() => t.close());

describe("Stop with only work left in the box", () => {
	test("from the chat, stops that work and the project is no longer working", async () => {
		const { ctr, chat: log } = await waiting(progress("working", ["done", "pending"]));
		const res = await owner.post(`/v1/chats/${log.id}/cancel`, {});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ stopped: true });
		const after = await readChat(log.id);
		expect(after.status).toBe("idle");
		expect(after.background).toEqual([]);
		expect(await readCtr(ctr.id)).toMatchObject({ status: "draft", agentState: "idle" });
	});

	test("from the chat, a project whose progress file is finished is done", async () => {
		const { ctr, chat: log } = await waiting(progress("done", ["done", "done", "done", "done"]));
		expect(await (await owner.post(`/v1/chats/${log.id}/cancel`, {})).json()).toEqual({ stopped: true });
		expect(await readCtr(ctr.id)).toMatchObject({ status: "done", agentState: "idle" });
	});

	test("from the project, a finished progress file makes it done, an unfinished one a draft", async () => {
		const finished = await waiting(progress("done", ["done", "done"]));
		expect((await owner.post(`/v1/containers/${finished.ctr.id}/stop`, {})).status).toBe(200);
		expect(await readCtr(finished.ctr.id)).toMatchObject({ status: "done", agentState: "idle" });
		expect((await readChat(finished.chat.id)).status).toBe("idle");

		const open = await waiting(null);
		await owner.post(`/v1/containers/${open.ctr.id}/stop`, {});
		expect(await readCtr(open.ctr.id)).toMatchObject({ status: "draft", agentState: "idle" });
	});

	test("a chat with nothing running or left in the box has nothing to stop", async () => {
		const [log] = await t.deps.db.insert(chat).values({ workspaceId: wsId, userId, status: "idle" }).returning();
		expect(await (await owner.post(`/v1/chats/${log!.id}/cancel`, {})).json()).toEqual({ stopped: false });
	});
});
