/** What an agent asked from an item's page gets (wave 21): the item's description beside the question. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { askText } from "./conversation-agents.ts";
import { DESCRIPTION_INLINE_MAX, describedItems } from "./items/description.ts";

let t: TestApp;
let owner: TestUser;
let outsider: TestUser;
let orgId: string;
let shed: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@shed.dev", "Owner");
	orgId = await t.createOrg(owner, "Shed");
	outsider = await t.addMember(owner, orgId, "other@shed.dev", "Other");
	shed = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED", orgAccess: "none" });
});
afterAll(() => t.close());

const base = { asker: "Owner", where: "the item SHED-1", conversationId: "cnv_1", message: "What is left?", transcript: [], thread: false, proposal: null, summaries: [], owner: null, ownsProject: null };

describe("the Ask context of an item", () => {
	test("the items looked at come with their descriptions, long ones cut, only those the asker may open", async () => {
		const a = (await (await owner.post(`/v1/projects/${shed}/items`, { title: "Tidy", body: "Sweep first." })).json()) as Item;
		const b = (await (await owner.post(`/v1/projects/${shed}/items`, { title: "Long", body: "x".repeat(DESCRIPTION_INLINE_MAX + 50) })).json()) as Item;
		const items = await describedItems(t.deps.db, orgId, owner.id, [`item:${a.key}`, `item:${b.key}`, "doc:doc_1", "item:NOPE-1"]);
		expect(items.map((i) => i.key)).toEqual(["SHED-1", "SHED-2"]);
		expect(items[1]!.description).toContain("yard item show SHED-2");
		const text = askText({ ...base, items });
		expect(text).toContain('<item key="SHED-1" title="Tidy">\nSweep first.\n</item>');
		// An org member the project is closed to does not get it.
		expect(await describedItems(t.deps.db, orgId, outsider.id, [`item:${a.key}`])).toEqual([]);
	});
});
