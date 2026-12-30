import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { inboxEntry, inboxMessage, inboxThread } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let orgId: string;
let ws: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@ask.dev", "Owner");
	orgId = await t.createOrg(owner, "Ask studio");
	member = await t.addMember(owner, orgId, "member@ask.dev");
	ws = await t.addWorkspace(orgId, owner, { slug: "site", name: "Site" });
});
afterAll(() => t.close());

type Session = { conversation: { id: string; name: string | null; linkedRefs: string[] } | null; lookingAt: string[] };

describe("Ask (W39)", () => {
	let id = "";

	test("the first open makes the caller's Ask conversation; later opens reuse it and update what it looks at", async () => {
		const first = (await (await member.post(`/v1/orgs/${orgId}/ask`, { lookingAt: [{ ref: "item:SITE-1", title: "Fix login" }] })).json()) as Session;
		expect(first.conversation?.name).toBe("ask");
		expect(first.lookingAt).toEqual(["item:SITE-1"]);
		id = first.conversation!.id;
		const again = (await (await member.post(`/v1/orgs/${orgId}/ask`, { lookingAt: [{ ref: "file:fil_1", title: "brief.pdf" }] })).json()) as Session;
		expect(again.conversation?.id).toBe(id);
		expect(again.lookingAt).toEqual(["file:fil_1"]);
		// Somebody else's Ask is their own.
		const theirs = (await (await owner.post(`/v1/orgs/${orgId}/ask`, {})).json()) as Session;
		expect(theirs.conversation?.id).not.toBe(id);
		const fresh = (await (await member.post(`/v1/orgs/${orgId}/ask`, { fresh: true })).json()) as Session;
		expect(fresh.conversation?.id).not.toBe(id);
	});

	test("Open in Chat names it; it is not an Ask conversation any more; only its owner may", async () => {
		expect((await owner.post(`/v1/ask/${id}/promote`, { title: "x" })).status).toBe(404);
		const res = await member.post(`/v1/ask/${id}/promote`, { title: "Login questions" });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { name: string }).name).toBe("login-questions");
		expect((await member.post(`/v1/ask/${id}/promote`, { title: "Again" })).status).toBe(404);
	});
});

describe("inbox chat, rule preview, folder rename (W31, W33)", () => {
	let thread = "";

	beforeAll(async () => {
		const [row] = await t.deps.db.insert(inboxThread).values({ orgId, projectId: ws, source: "mail", subject: "Invoice for March", preview: "Attached", audience: "person" }).returning();
		thread = row!.id;
		await t.deps.db.insert(inboxEntry).values([{ threadId: thread, userId: member.id }, { threadId: thread, userId: owner.id }]);
		await t.deps.db.insert(inboxMessage).values({ threadId: thread, kind: "mail_in", fromAddr: "billing@vendor.example", fromName: "Vendor billing", toAddrs: ["support@ask.dev"], bodyText: "See attached" });
	});

	test("the thread's internal chat is made once, with everyone holding the thread", async () => {
		const a = (await (await member.post(`/v1/inbox/${thread}/chat`, {})).json()) as { conversationId: string };
		const b = (await (await owner.post(`/v1/inbox/${thread}/chat`, {})).json()) as { conversationId: string };
		expect(a.conversationId).toBe(b.conversationId);
		const detail = (await (await member.get(`/v1/inbox/${thread}`)).json()) as { thread: { conversationId: string } };
		expect(detail.thread.conversationId).toBe(a.conversationId);
		const conv = (await (await owner.get(`/v1/conversations/${a.conversationId}`)).json()) as { kind: string };
		expect(conv.kind).toBe("inbox");
	});

	test("a draft rule's preview lists the seeded threads it would catch", async () => {
		const res = await owner.post(`/v1/inbox/rules/preview`, { orgId, rules: [{ name: "Vendors", match: { senderDomain: "vendor.example" }, actions: { label: "billing" } }] });
		expect(res.status).toBe(200);
		const body = (await res.json()) as { scanned: number; matches: { threadId: string; from: string; rules: { name: string }[]; actions: { label?: string } }[] };
		expect(body.scanned).toBeGreaterThan(0);
		expect(body.matches.map((m) => m.threadId)).toEqual([thread]);
		expect(body.matches[0]!.from).toBe("Vendor billing");
		expect(body.matches[0]!.actions.label).toBe("billing");
		expect((await member.post(`/v1/inbox/rules/preview`, { orgId })).status).toBe(403);
	});

	test("a folder is renamed and moved by its owner only", async () => {
		const f = (await (await member.post(`/v1/orgs/${orgId}/inbox/folders`, { name: "Later" })).json()) as { id: string };
		const res = await member.patch(`/v1/inbox/folders/${f.id}`, { name: "Someday", position: 3 });
		expect(((await res.json()) as { name: string; position: number }).name).toBe("Someday");
		expect((await owner.patch(`/v1/inbox/folders/${f.id}`, { name: "Mine" })).status).toBe(404);
	});
});
