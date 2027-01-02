import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CommentThread, PrototypeAgentResult, PrototypePinsToItemsResult } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { comment, item, objectLink } from "../db/schema/index.ts";
import { ensureObject } from "../lib/objects.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { clock, placeOf, refineInstructions } from "./prototypes.ts";

let t: TestApp;
let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let orgId: string;
let project: string;
let proto: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@proto.dev", "Owner");
	orgId = await t.createOrg(owner, "Proto");
	viewer = await t.addMember(owner, orgId, "viewer@proto.dev", "Viewer", "viewer");
	outsider = await t.signUp("out@elsewhere.dev");
	await t.createOrg(outsider, "Elsewhere");
	project = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" });
	proto = await ensureObject(t.deps.db, { kind: "prototype", refId: ".yard/prototypes/onboarding.yproto", orgId, projectId: project, title: "Onboarding", path: ".yard/prototypes/onboarding.yproto" });
});
afterAll(() => t.close());

const comment_ = async (body: string, anchor: Record<string, unknown>) => (await (await owner.post(`/v1/objects/${proto}/comments`, { body, anchor })).json()) as CommentThread;

describe("prototype review (A47)", () => {
	let timed: CommentThread;
	let pin: CommentThread;

	test("timecoded comments and pins keep their round", async () => {
		timed = await comment_("The welcome copy is too long", { kind: "time", at: 12.5, round: 3 });
		pin = await comment_("This button should say Continue", { kind: "frame", frameId: "welcome", x: 0.4, y: 0.8, at: 4, round: 3 });
		expect(timed.anchor).toMatchObject({ kind: "time", at: 12.5, round: 3 });
		expect(pin.anchor).toMatchObject({ kind: "frame", frameId: "welcome", round: 3 });
		await comment_("Old round note", { kind: "time", at: 1, round: 2 });
	});

	test("refine makes an item for the next round from the round's open comments (the fake agent is offline)", async () => {
		const res = await owner.post(`/v1/objects/${proto}/prototype/refine`, { round: 3, prompt: "Keep it short" });
		expect(res.status).toBe(200);
		const out = (await res.json()) as PrototypeAgentResult;
		expect(out.round).toBe(3);
		expect(out.comments).toBe(2);
		expect(out.item.key).toMatch(/^SHED-\d+$/);
		expect(out.item.notStarted?.code).toBe("runner_offline");
		const [row] = await t.deps.db.select().from(item).where(eq(item.id, out.item.itemId));
		expect(row!.title).toBe("Refine Onboarding (from round 3)");
		expect(row!.instructions).toContain("starting from round 3");
		expect(row!.instructions).toContain("0:12 in round 3: The welcome copy is too long");
		expect(row!.instructions).toContain("pin on screen `welcome` (40%, 80%) at 0:04 in round 3");
		expect(row!.instructions).not.toContain("Old round note");
		expect(row!.instructions).toContain("Keep it short");
	});

	test("implement builds the round in code", async () => {
		const out = (await (await owner.post(`/v1/objects/${proto}/prototype/implement`, {})).json()) as PrototypeAgentResult;
		expect(out.round).toBe(3);
		const [row] = await t.deps.db.select().from(item).where(eq(item.id, out.item.itemId));
		expect(row!.instructions).toContain("in this project's code");
	});

	test("pins become items once, linked to the prototype, with a reply on the thread", async () => {
		const res = await owner.post(`/v1/objects/${proto}/prototype/items`, { threadIds: [pin.id, timed.id] });
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as PrototypePinsToItemsResult;
		expect(items.map((i) => i.title)).toEqual(["This button should say Continue", "The welcome copy is too long"]);
		expect(items.every((i) => !i.existing)).toBe(true);
		const replies = await t.deps.db.select().from(comment).where(eq(comment.threadId, pin.id));
		expect(replies.at(-1)!.body).toBe(`Made ${items[0]!.key}: This button should say Continue`);
		const links = await t.deps.db.select().from(objectLink).where(and(eq(objectLink.toObjectId, proto), eq(objectLink.relation, "started_from")));
		expect(links.length).toBeGreaterThanOrEqual(2);
		const again = (await (await owner.post(`/v1/objects/${proto}/prototype/items`, { threadIds: [pin.id] })).json()) as PrototypePinsToItemsResult;
		expect(again.items[0]).toMatchObject({ key: items[0]!.key, existing: true });
	});

	test("viewers cannot, other orgs and other objects get 404", async () => {
		expect((await viewer.post(`/v1/objects/${proto}/prototype/refine`, {})).status).toBe(403);
		expect((await outsider.post(`/v1/objects/${proto}/prototype/refine`, {})).status).toBe(404);
		expect((await outsider.post(`/v1/objects/${proto}/prototype/items`, { threadIds: [pin.id] })).status).toBe(404);
		const doc = await ensureObject(t.deps.db, { kind: "doc", refId: "doc_x", orgId, projectId: project, title: "Doc" });
		expect((await owner.post(`/v1/objects/${doc}/prototype/refine`, {})).status).toBe(404);
		const other = await ensureObject(t.deps.db, { kind: "prototype", refId: ".yard/prototypes/other.yproto", orgId, projectId: project, title: "Other", path: ".yard/prototypes/other.yproto" });
		expect((await owner.post(`/v1/objects/${other}/prototype/items`, { threadIds: [pin.id] })).status).toBe(404);
	});
});

describe("helpers", () => {
	test("clock and placeOf say where a comment is", () => {
		expect(clock(72.4)).toBe("1:12");
		expect(placeOf({ kind: "time", at: 5, end: 9 })).toBe("0:05–0:09");
		expect(placeOf({ kind: "frame", frameId: "a" })).toBe("screen `a`");
		expect(placeOf({ kind: "frame", frameId: "a", x: 0.1, y: 0.2, w: 0.3, h: 0.25, round: 2 })).toBe("area on screen `a` (10%, 20% to 40%, 45%) in round 2");
	});

	test("refine with no comments asks for what the prompt says", () => {
		const text = refineInstructions({ title: "P", path: ".yard/prototypes/p.yproto" }, 1, [], "Bigger type");
		expect(text).toContain("add its next round, starting from round 1");
		// A later round may be there already: it is never written over.
		expect(text).toContain("one above the highest there");
		expect(text).toContain("keep every round it has as it is");
		expect(text).toContain("There are no open comments");
	});
});
