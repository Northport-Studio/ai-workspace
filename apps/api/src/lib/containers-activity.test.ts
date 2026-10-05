import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentTodo, ChatActivity, ContainerStatusEvent } from "@yard/shared/contract";
import { chat, container, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

let t: TestApp;

beforeAll(async () => {
	t = await createTestApp();
});
afterAll(async () => {
	await t.close();
});

const until = async <T>(read: () => T, ok: (value: T) => boolean, ms = 4_000): Promise<T> => {
	const end = Date.now() + ms;
	for (;;) {
		const value = read();
		if (ok(value) || Date.now() > end) return value;
		await Bun.sleep(50);
	}
};

test("the steps of the plan's previous task are dropped when the next one starts", async () => {
	const { db, chats, broker } = t.deps;
	const owner = await t.signUp("steps@northport.dev");
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [ws] = await db.insert(workspace).values({ orgId: org.id, slug: "steps", name: "Steps", status: "ready" }).returning();
	const [row] = await db.insert(container).values({ workspaceId: ws!.id, slug: "task", title: "Task", instructions: "x", status: "ready", agentState: "running" }).returning();
	const [log] = await db.insert(chat).values({ workspaceId: ws!.id, containerId: row!.id }).returning();

	const ticks: ContainerStatusEvent[] = [];
	broker.subscribe(`ws:${ws!.id}`, {
		send: (text) => {
			const event = JSON.parse(text) as { name: string; payload: ContainerStatusEvent };
			if (event.name === "container.status" && event.payload.tick) ticks.push(event.payload);
		},
	});
	const step = (label: string, done: boolean): ChatActivity => ({ id: label, kind: "read", label, done });
	const activity = (s: ChatActivity) => chats.activityChanged.forEach((hook) => hook(log!, s));
	const plan = async (todos: AgentTodo[]) => {
		for (const hook of chats.planChanged) await hook(log!, todos);
	};
	const last = () => ticks.at(-1)?.activity ?? null;

	await plan([{ text: "Sketch the change", status: "in_progress" }, { text: "Write the code", status: "pending" }]);
	activity(step("Read a.ts", false));
	activity(step("Read a.ts", true));
	activity(step("Read b.ts", false));
	activity(step("Read b.ts", true));
	expect((await until(last, (a) => a?.steps.length === 2))?.steps).toEqual(["Read a.ts", "Read b.ts"]);

	// The same task, ticked again: nothing is dropped.
	await plan([{ text: "Sketch the change", status: "in_progress" }, { text: "Write the code", status: "pending" }]);
	activity(step("Read c.ts", false));
	activity(step("Read c.ts", true));
	expect((await until(last, (a) => a?.steps.length === 3))?.steps).toEqual(["Read a.ts", "Read b.ts", "Read c.ts"]);

	// The next task: the list starts again, and that is announced by itself.
	await plan([{ text: "Sketch the change", status: "completed" }, { text: "Write the code", status: "in_progress" }]);
	expect((await until(last, (a) => a?.steps.length === 0))?.steps).toEqual([]);
	activity(step("Edited c.ts", true));
	expect((await until(last, (a) => a?.steps.length === 1))?.steps).toEqual(["Edited c.ts"]);
}, 15_000);
