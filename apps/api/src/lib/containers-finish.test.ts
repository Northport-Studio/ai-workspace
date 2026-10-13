/**
 * When an implement turn ends well, the project turns done: by the agent's CLI to-do list, or by its progress file
 * (`state: done`, every step done) when a to-do of the turn was left open.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { ProjectProgress } from "@yard/shared";
import type { ChatRow } from "./chat/engine.ts";
import { container, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

const progress = (state: ProjectProgress["state"], marks: ("done" | "pending")[]): ProjectProgress => ({
	state,
	currentPhase: null,
	updated: null,
	lastAction: null,
	phases: [{ title: null, steps: marks.map((status, i) => ({ n: i + 1, text: `Step ${i + 1}`, status, note: null, commit: null })) }],
});

/** An implement turn of a working project ending well, with a to-do of the CLI's still pending; the project's stage after. */
async function endTurn(filed: ProjectProgress | null): Promise<string> {
	const [ctr] = await t.deps.db
		.insert(container)
		.values({ workspaceId: wsId, slug: `p-${crypto.randomUUID().slice(0, 8)}`, title: "Bulk select", instructions: "x", status: "ready", agentState: "running", startedBy: alex.id, progress: filed })
		.returning();
	const turn = {
		chat: { containerId: ctr!.id } as ChatRow,
		mode: "implement",
		userId: alex.id,
		ok: true,
		cancelled: false,
		questions: [],
		error: null,
		todos: [{ text: "Push the branch", status: "pending" }],
		background: [],
	};
	// The project's canvas block cannot be updated without a runner; the stage is stored before that.
	for (const hook of t.deps.chats.turnEnded) await hook(turn as never).catch(() => {});
	const [row] = await t.deps.db.select().from(container).where(eq(container.id, ctr!.id));
	return row!.status;
}

describe("an implement turn that ends well", () => {
	test("with a to-do open but a finished progress file, is done", async () => {
		expect(await endTurn(progress("done", ["done", "done"]))).toBe("done");
	});

	test("with a to-do open and the progress file not finished, stays working", async () => {
		expect(await endTurn(progress("done", ["done", "pending"]))).toBe("ready");
		expect(await endTurn(progress("working", ["done", "done"]))).toBe("ready");
		expect(await endTurn(null)).toBe("ready");
	});
});
