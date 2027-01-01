/**
 * An agent's message carries its run for the run card (Ask, W19): an answer's chat turn, or the task run a channel
 * message started, or the run it names; with the research the run's turns read or cited (`research_use.run_id`), only
 * what the viewer may open.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { conversation, conversationMessage, item, research, researchUse, run } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { messageDtos, type MessageRow } from "../conversations.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let shop: string;
let vault: string;
let convId: string;
let seq = 0;
let runNumber = 0;

async function message(values: Partial<MessageRow>): Promise<MessageRow> {
	const [row] = await t.deps.db
		.insert(conversationMessage)
		.values({ conversationId: convId, seq: ++seq, userId: alex.id, body: "answer", agentMeta: { label: "claude", provider: "claude", read: [] }, ...values })
		.returning();
	return row!;
}
async function turnRun(chat: string, turn: string, values: Partial<typeof run.$inferInsert> = {}) {
	const [row] = await t.deps.db
		.insert(run)
		.values({ orgId, projectId: shop, number: ++runNumber, kind: "agent", sourceTable: "chat_turn", sourceId: `${chat}:${turn}`, title: "Research for SHOP-1", status: "succeeded", ...values })
		.returning();
	return row!;
}
async function doc(projectId: string, title: string, layer: "foundation" | "topic" | "deep" = "topic") {
	const [row] = await t.deps.db.insert(research).values({ orgId, homeProjectId: projectId, docId: `doc_${title.length}${layer}`, title, layer, category: "Rendering" }).returning();
	return row!;
}
const use = (researchId: string, turn: string, version = 1) => t.deps.db.insert(researchUse).values({ researchId, orgId, projectId: shop, runId: turn, version });

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	shop = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", key: "SHOP" });
	vault = await t.addWorkspace(orgId, alex, { slug: "vault", name: "Vault", key: "VLT", orgAccess: "none" });
	expect((await alex.put(`/v1/workspaces/${shop}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	const [conv] = await t.deps.db.insert(conversation).values({ orgId, workspaceId: shop, kind: "channel", name: "ask", createdBy: alex.id }).returning();
	convId = conv!.id;
});
afterAll(() => t.close());

describe("an agent message's run", () => {
	test("an answer: its turn's run, with the research the turn used (deduped, newest version, first-used order)", async () => {
		const csm = await doc(shop, "Cascaded shadow maps");
		const pcf = await doc(shop, "Soft shadows", "foundation");
		const r = await turnRun("cht_a", "trn_answer");
		await use(csm.id, "trn_answer", 1);
		await use(pcf.id, "trn_answer", 1);
		await use(csm.id, "trn_answer", 3);
		await use(pcf.id, "trn_other", 1);
		const row = await message({ agentTurnId: "trn_answer" });
		const [dto] = await messageDtos(t.deps.db, [row], alex.id);
		expect(dto!.run).toEqual({
			id: r.id,
			number: r.number,
			title: "Research for SHOP-1",
			status: "succeeded",
			research: [
				{ id: csm.id, title: "Cascaded shadow maps", layer: "topic", version: 3, docId: csm.docId, homeProjectId: shop },
				{ id: pcf.id, title: "Soft shadows", layer: "foundation", version: 1, docId: pcf.docId, homeProjectId: shop },
			],
		});
	});

	test("research the viewer may not open is left out", async () => {
		const open = await doc(shop, "Shadow bias");
		const hidden = await doc(vault, "Vault notes");
		await turnRun("cht_b", "trn_mixed");
		await use(open.id, "trn_mixed");
		await use(hidden.id, "trn_mixed");
		const row = await message({ agentTurnId: "trn_mixed" });
		const [mine] = await messageDtos(t.deps.db, [row], alex.id);
		const [theirs] = await messageDtos(t.deps.db, [row], hannah.id);
		expect(mine!.run!.research.map((r) => r.title)).toEqual(["Shadow bias", "Vault notes"]);
		expect(theirs!.run!.research.map((r) => r.title)).toEqual(["Shadow bias"]);
		// A broadcast (no viewer) carries the run, not the research.
		const [broadcast] = await messageDtos(t.deps.db, [row], "");
		expect(broadcast!.run!.research).toEqual([]);
	});

	test("a task message: the item's first agent run from when it was handed over", async () => {
		const [task] = await t.deps.db.insert(item).values({ orgId, projectId: shop, number: 1, title: "Shadows" }).returning();
		await turnRun("cht_old", "trn_old", { itemId: task!.id, createdAt: new Date(Date.now() - 3_600_000) });
		const started = await turnRun("cht_task", "trn_task", { itemId: task!.id, status: "running" });
		await turnRun("cht_task", "trn_later", { itemId: task!.id, createdAt: new Date(Date.now() + 60_000) });
		const bias = await doc(shop, "Depth bias");
		await use(bias.id, "trn_task");
		const row = await message({ agentTurnId: `task_${task!.id}`, taskItemId: task!.id });
		const [dto] = await messageDtos(t.deps.db, [row], alex.id);
		expect(dto!.run).toMatchObject({ id: started.id, status: "running", research: [{ id: bias.id, title: "Depth bias" }] });
	});

	test("a message naming its run shows it; people's messages and unknown turns have none", async () => {
		const named = await turnRun("cht_n", "trn_named", { status: "failed" });
		const rows = [await message({ agentTurnId: "turn_x", runId: named.id }), await message({ agentTurnId: "trn_missing" }), await message({ agentMeta: null, body: "a question" })];
		const dtos = await messageDtos(t.deps.db, rows, alex.id);
		expect(dtos.map((d) => d.run?.id ?? null)).toEqual([named.id, null, null]);
		expect(dtos[0]!.run!.status).toBe("failed");
	});
});
