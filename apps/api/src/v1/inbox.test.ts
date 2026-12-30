import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { inboxThread } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
let ws: string;

const mail = (headers: Record<string, string>, body: string) =>
	`${Object.entries(headers)
		.map(([k, v]) => `${k}: ${v}`)
		.join("\r\n")}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`;

const post = (url: string, raw: string, type = "message/rfc822") => t.request(new URL(url).pathname, { method: "POST", body: raw, headers: { "content-type": type }, origin: null });

beforeAll(async () => {
	t = await createTestApp({ INBOUND_MAIL_DOMAIN: "mail.yard.test" });
	owner = await t.signUp("owner@studio.dev", "Owner");
	orgId = await t.createOrg(owner, "Studio");
	member = await t.addMember(owner, orgId, "member@studio.dev");
	outsider = await t.signUp("out@elsewhere.dev");
	ws = await t.addWorkspace(orgId, owner, { slug: "client-site", name: "Client site" });
});
afterAll(() => t.close());

describe("inbound client mail (W30)", () => {
	let hook = "";
	let sourceId = "";

	test("an admin adds a source; its webhook URL is shown once; members cannot see sources", async () => {
		const res = await owner.post(`/v1/orgs/${orgId}/inbox/sources`, { name: "Support", address: "support" });
		expect(res.status).toBe(200);
		const s = (await res.json()) as { id: string; address: string; hookUrl: string };
		expect(s.address).toBe("support@mail.yard.test");
		expect(s.hookUrl).toContain("/v1/hooks/mail/yim_");
		hook = s.hookUrl;
		sourceId = s.id;
		const listed = (await (await owner.get(`/v1/orgs/${orgId}/inbox/sources`)).json()) as { sources: { hookUrl: string | null }[] };
		expect(listed.sources[0]!.hookUrl).toBeNull();
		expect((await member.get(`/v1/orgs/${orgId}/inbox/sources`)).status).toBe(403);
		expect((await owner.post(`/v1/orgs/${orgId}/inbox/sources`, { name: "Again", address: "support" })).status).toBe(409);
	});

	test("a sender-domain rule files mail into the project; the same Message-ID twice is one message; a reply threads", async () => {
		const rule = await owner.post(`/v1/orgs/${orgId}/inbox/rules`, { name: "Client", match: { senderDomain: "client.example" }, actions: { fileIntoProject: ws, owner: member.id, label: "client" } });
		expect(rule.status).toBe(200);
		const raw = mail({ From: "Ana <ana@client.example>", To: "support@mail.yard.test", Subject: "Export broken", "Message-ID": "<a1@client.example>" }, "The export button does nothing.");
		const first = (await (await post(hook, raw)).json()) as { threadId: string; duplicate: boolean };
		expect(first.duplicate).toBe(false);
		const again = (await (await post(hook, raw)).json()) as { threadId: string; duplicate: boolean };
		expect(again).toEqual({ ...first, duplicate: true });

		const detail = (await (await member.get(`/v1/inbox/${first.threadId}`)).json()) as { thread: { projectId: string; ownerId: string; labels: string[]; entry: { reason: string } | null }; messages: { kind: string }[] };
		expect(detail.thread.projectId).toBe(ws);
		expect(detail.thread.ownerId).toBe(member.id);
		expect(detail.thread.labels).toEqual(["client"]);
		expect(detail.thread.entry?.reason).toBe("owner");
		expect(detail.messages).toHaveLength(1);
		expect((await outsider.get(`/v1/inbox/${first.threadId}`)).status).toBe(404);

		// The member answers; the mail goes out with threading headers and a tagged Reply-To.
		const sent = await member.post(`/v1/inbox/${first.threadId}/reply`, { body: "Fixed in the next build." });
		expect(sent.status).toBe(200);
		const out = t.deps.mailer.list("ana@client.example").at(-1)!;
		expect(out.subject).toBe("Re: Export broken");
		expect(out.headers?.["In-Reply-To"]).toBe("<a1@client.example>");
		expect(out.headers?.["Reply-To"]).toBe(`support+${first.threadId}@mail.yard.test`);

		// Her answer, sent to the tagged address, lands in the same thread.
		const back = (await (await post(hook, mail({ From: "ana@client.example", To: `support+${first.threadId}@mail.yard.test`, Subject: "Re: Export broken", "Message-ID": "<a2@client.example>" }, "Thanks!"))).json()) as { threadId: string };
		expect(back.threadId).toBe(first.threadId);
		const after = (await (await member.get(`/v1/inbox/${first.threadId}`)).json()) as { messages: { kind: string }[] };
		expect(after.messages.map((m) => m.kind)).toEqual(["mail_in", "mail_out", "mail_in"]);
	});

	test("JSON-wrapped raw mail is accepted; over 10 MB is refused; a rotated token stops the old URL", async () => {
		expect((await post(hook, JSON.stringify({ raw: mail({ From: "x@other.example", To: "support@mail.yard.test", Subject: "Hi", "Message-ID": "<j1@other.example>" }, "hello") }), "application/json")).status).toBe(200);
		const big = await t.request(new URL(hook).pathname, { method: "POST", body: "x".repeat(10 * 1024 * 1024 + 1), headers: { "content-type": "message/rfc822" }, origin: null });
		expect(big.status).toBe(413);
		const rotated = (await (await owner.patch(`/v1/inbox/sources/${sourceId}`, { rotateToken: true })).json()) as { hookUrl: string };
		expect(rotated.hookUrl).not.toBe(hook);
		expect((await post(hook, mail({ From: "x@other.example", Subject: "Hi" }, "x"))).status).toBe(404);
		hook = rotated.hookUrl;
		expect((await post(hook, mail({ From: "x@other.example", Subject: "Hi again", "Message-ID": "<j2@other.example>" }, "x"))).status).toBe(200);
	});

	test("the rule tester says what would happen", async () => {
		const res = (await (await owner.post("/v1/inbox/rules/test", { orgId, sample: { from: "bo@client.example" } })).json()) as { matched: { name: string }[]; actions: { fileIntoProject?: string } };
		expect(res.matched.map((m) => m.name)).toEqual(["Client"]);
		expect(res.actions.fileIntoProject).toBe(ws);
	});
});

describe("inbox core (W27)", () => {
	test("views, per-person copies and bulk actions that skip what the caller cannot see", async () => {
		const list = (await (await member.get(`/v1/orgs/${orgId}/inbox`)).json()) as { threads: { id: string }[]; unread: number };
		expect(list.threads.length).toBeGreaterThan(0);
		const id = list.threads[0]!.id;
		const [hidden] = await t.deps.db.insert(inboxThread).values({ orgId, source: "agent", subject: "Owner only", audience: "person" }).returning();

		const res = (await (await member.post("/v1/inbox/bulk", { threadIds: [id, hidden!.id], action: "archive" })).json()) as { changed: number; skipped: string[] };
		expect(res).toEqual({ changed: 1, skipped: [hidden!.id] });
		const archived = (await (await member.get(`/v1/orgs/${orgId}/inbox?view=archived`)).json()) as { threads: { id: string }[] };
		expect(archived.threads.map((x) => x.id)).toContain(id);

		const snoozed = await member.post(`/v1/inbox/${id}/snooze`, { until: "2099-01-01T08:00:00Z" });
		expect(snoozed.status).toBe(200);
		expect((await member.post(`/v1/inbox/${id}/snooze`, {})).status).toBe(400);
		const folder = (await (await member.post(`/v1/orgs/${orgId}/inbox/folders`, { name: "Later" })).json()) as { id: string };
		const filed = (await (await member.post(`/v1/inbox/${id}/folder`, { folderId: folder.id })).json()) as { entry: { folderId: string } };
		expect(filed.entry.folderId).toBe(folder.id);
	});

	test("an item made from a thread is linked to it", async () => {
		const list = (await (await member.get(`/v1/orgs/${orgId}/inbox?view=all`)).json()) as { threads: { id: string; projectId: string | null }[] };
		const filed = list.threads.find((x) => x.projectId === ws)!;
		const res = await member.post(`/v1/inbox/${filed.id}/item`, {});
		expect(res.status).toBe(200);
		const made = (await res.json()) as { itemId: string; key: string; thread: { aboutItemId: string; links: string[] } };
		expect(made.thread.aboutItemId).toBe(made.itemId);
		expect(made.thread.links).toContain(`item:${made.itemId}`);
	});
});
