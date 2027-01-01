// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { InboxRule, InboxRulePreviewResult, InboxThread } from "@yard/shared/contract";
import { AskContextRegistry } from "#lib/ask/ask-context.svelte.ts";
import { askBody, plainBody } from "#lib/ask/ask-panel.svelte.ts";
import { bellItem } from "#lib/shell/notify/inbox-bell.svelte.ts";
import type { InboxClient } from "./inbox-client.ts";
import { belongs, InboxSystem, placeThread } from "./inbox.svelte.ts";
import { sharedRefs } from "#lib/chat-web/message-cards.ts";
import { agentOf, badgeOf, INBOX_VIEWS, inboxKey, inboxQuery, linkChips, positionText, rowRun, sortThreads, stepThread, viaOf } from "./inbox-model.ts";
import { draftOf, draftProblem, emptyDraft, RulesSystem, ruleOf, thenText, whenText } from "./rules.svelte.ts";
import { sourceAddress } from "./sources.svelte.ts";

const thread = (over: Partial<InboxThread> = {}): InboxThread => ({
	id: "t1",
	orgId: "o1",
	projectId: null,
	source: "agent",
	sourceRef: null,
	subject: "Which retry policy?",
	preview: "Back off or give up",
	status: "new",
	ownerId: null,
	aboutItemId: null,
	replyDueAt: null,
	audience: "person",
	offers: [{ id: "o1", kind: "answer", label: "Pick one", options: ["Back off", "Give up"] }],
	links: [],
	labels: [],
	conversationId: null,
	lastActivityAt: "2026-12-30T09:00:00.000Z",
	settledAt: null,
	createdAt: "2026-12-30T09:00:00.000Z",
	entry: { readAt: null, archivedAt: null, folderId: null, snoozedUntil: null, snoozeCondition: null, reason: "direct" },
	...over,
}) as InboxThread;

describe("inbox list", () => {
	test("placeThread keeps newest first and drops what left", () => {
		const a = thread({ id: "a", lastActivityAt: "2026-12-30T08:00:00.000Z" });
		const b = thread({ id: "b", lastActivityAt: "2026-12-30T10:00:00.000Z" });
		expect(placeThread([a], b).map((t) => t.id)).toEqual(["b", "a"]);
		expect(placeThread([b, a], b, false).map((t) => t.id)).toEqual(["a"]);
	});
	test("an archived thread leaves the inbox view", () => {
		const t = thread({ entry: { ...thread().entry!, archivedAt: "2026-12-30T09:30:00.000Z" } });
		expect(belongs("inbox", t, new Date("2026-12-30T10:00:00Z"))).toBe(false);
		expect(belongs("archived", t, new Date("2026-12-30T10:00:00Z"))).toBe(true);
	});
	test("a question is badged and the keys step", () => {
		expect(badgeOf(thread())?.label).toBe("Question");
		expect(badgeOf(thread({ settledAt: "2026-12-30T09:10:00.000Z" }))).toBeNull();
		expect(inboxKey({ key: "j", metaKey: false, ctrlKey: false, altKey: false })).toBe("next");
		expect(inboxKey({ key: "j", metaKey: true, ctrlKey: false, altKey: false })).toBeNull();
		const list = [{ id: "a" }, { id: "b" }];
		expect(stepThread(list, "a", 1)?.id).toBe("b");
		expect(stepThread(list, "b", 1)).toBeNull();
		expect(positionText(list, "b")).toBe("2 of 2");
	});
	test("sort, mentions, the moved badge and the row's agent", () => {
		const a = thread({ id: "a", lastActivityAt: "2026-12-30T08:00:00.000Z", entry: { ...thread().entry!, readAt: "2026-12-30T08:10:00.000Z" } });
		const b = thread({ id: "b", lastActivityAt: "2026-12-30T07:00:00.000Z" });
		const c = thread({ id: "c", lastActivityAt: "2026-12-30T09:00:00.000Z", entry: { ...thread().entry!, readAt: "2026-12-30T09:10:00.000Z" } });
		expect(sortThreads([c, a, b], "oldest").map((t) => t.id)).toEqual(["b", "a", "c"]);
		expect(sortThreads([c, a, b], "unread").map((t) => t.id)).toEqual(["b", "c", "a"]);
		expect(inboxQuery({ view: "", show: "mentions", project: null, folder: null, search: "" }).q).toBe("source:mention,comment");
		expect(inboxQuery({ view: "mail", show: "mentions", project: null, folder: null, search: "" }).q).toBe("source:mail");
		expect(badgeOf(thread({ offers: [], labels: ["failover"] }))?.label).toBe("Moved");
		expect(agentOf(thread({ labels: ["agent:codex"] }), [{ provider: "claude" }])).toBe("codex");
		expect(agentOf(thread(), [{ provider: "gemini" }])).toBe("gemini");
		expect(agentOf(thread({ source: "mail" }), [])).toBeNull();
		expect(viaOf(thread({ source: "mention", sourceRef: "/acme/chat/#harbor" }))).toBe("in #harbor");
	});
	test("a run entry shows its number, machine and diff; progress and step only while it runs (w18 F2)", () => {
		const run = { id: "run_9", number: 1192, status: "running", machine: "gpu-box", progress: 60, step: "Running tests · 3 of 5", additions: 120, deletions: 14, files: 6 };
		const t = thread({ run, links: ["run:run_9", "item:itm_abc", "doc:doc_x"] });
		expect(rowRun(t, "acme", "WEB")).toEqual({ number: 1192, machine: "gpu-box", href: "/acme/WEB/runs/run_9", additions: 120, deletions: 14, files: 6, step: "Running tests · 3 of 5", progress: 60 });
		// A run measured by a runner before 0.74.1 has no file count: none is said.
		expect(rowRun({ run: { ...run, files: 0 } }, "acme", null)?.files).toBe(0);
		expect(rowRun({ run: { ...run, status: "succeeded" } }, "acme", null)).toMatchObject({ href: "/acme/all/runs/run_9", step: null, progress: null, additions: 120 });
		expect(rowRun(thread(), "acme", null)).toBeNull();
		expect(linkChips(t).map((c) => c.key)).toEqual(["item:itm_abc", "doc:doc_x"]);
	});
	test("the Sent view lists what one wrote, so live events never add to it", () => {
		expect(belongs("sent", thread(), new Date("2026-12-30T10:00:00Z"))).toBe(false);
		expect(INBOX_VIEWS.some((v) => v.view === "sent")).toBe(true);
	});
});

describe("share to chat", () => {
	test("posts the thread as a Shared from Inbox card and offers to open the channel", async () => {
		const posted: { id: string; body: string }[] = [];
		const toasts: { text: string; open?: string }[] = [];
		const went: string[] = [];
		const client = {
			channels: async () => [{ id: "c1", kind: "channel", name: "harbor" }],
			post: async (id: string, body: string) => (posted.push({ id, body }), {}),
		} as unknown as InboxClient;
		const inbox = new InboxSystem({ org: () => ({ id: "o1", slug: "acme" }), me: () => null, projects: () => [], people: () => [], goto: (h) => went.push(h), notify: (text, _tone, _undo, open) => toasts.push({ text, open: open?.label }), client });
		inbox.threads = [thread()];
		expect(await inbox.shareChannels()).toEqual([{ id: "c1", name: "harbor" }]);
		expect(await inbox.shareToChat("t1", { id: "c1", name: "harbor" })).toBe(true);
		expect(posted[0]?.id).toBe("c1");
		expect(sharedRefs(posted[0]!.body).shared[0]).toMatchObject({ thread: "t1", title: "Which retry policy?" });
		expect(toasts).toEqual([{ text: "Shared to #harbor", open: "Open" }]);
	});
});

describe("the bell reads the inbox", () => {
	test("a question wants input, unread, and opens its thread", () => {
		const n = bellItem(thread(), "/acme/inbox");
		expect(n).toMatchObject({ id: "t1", kind: "needs_input", readAt: null, href: "/acme/inbox?t=t1", title: "Which retry policy?" });
	});
	test("a settled thread is done", () => {
		expect(bellItem(thread({ settledAt: "2026-12-30T09:10:00.000Z", offers: [] }), "/acme/inbox").kind).toBe("done");
	});
});

describe("rules", () => {
	const rule: InboxRule = { id: "r1", orgId: "o1", name: "Invoices", position: 0, enabled: true, createdAt: "", match: { senderDomain: "vendor.example", subjectContains: "Invoice" }, actions: { folder: "f1", markRead: true } };
	test("a draft round-trips and leaves empty fields out", () => {
		expect(ruleOf(draftOf(rule))).toEqual({ name: "Invoices", match: rule.match, actions: rule.actions, enabled: true });
		expect(ruleOf({ ...emptyDraft(), senderDomain: "@x.example", replyDueHours: "4", label: "x" }).match).toEqual({ senderDomain: "x.example" });
	});
	test("a draft needs a match and an action", () => {
		expect(draftProblem(emptyDraft())).toContain("matches");
		expect(draftProblem({ ...emptyDraft(), sender: "a@b.c" })).toContain("does");
		expect(draftProblem(draftOf(rule))).toBeNull();
	});
	test("rules in words", () => {
		expect(whenText(rule)).toBe("from vendor.example, subject has “Invoice”");
		expect(thenText(rule, { folder: () => "Billing", project: () => undefined, person: () => undefined })).toBe("file in Billing, mark read");
	});
	test("testing a draft shows its matches; saving adds it", async () => {
		const sent: unknown[] = [];
		const result: InboxRulePreviewResult = { scanned: 3, matches: [{ threadId: "t1", subject: "Invoice 1", from: "billing@vendor.example", source: "mail", lastActivityAt: "", rules: [], actions: {} }] };
		const client = {
			rules: async () => [],
			preview: async (_org: string, rules?: unknown[]) => (sent.push(rules), result),
			addRule: async (_org: string, body: Omit<InboxRule, "id" | "orgId" | "createdAt" | "position"> & { position?: number }) => ({ ...rule, ...body, id: "r9", position: body.position ?? 0 }),
		} as unknown as InboxClient;
		const rules = new RulesSystem({ org: () => ({ id: "o1" }), notify: () => {}, client });
		rules.edit("new");
		rules.change({ ...emptyDraft(), senderDomain: "vendor.example" });
		await rules.test();
		expect(rules.preview?.matches.length).toBe(1);
		expect(sent[0]).toEqual([{ name: "", match: { senderDomain: "vendor.example" }, actions: { label: "test" }, enabled: true }]);
		expect(await rules.save()).toBe(false);
		rules.change({ ...rules.draft, folder: "f1" });
		expect(await rules.save()).toBe(true);
		expect(rules.rules.map((r) => r.id)).toEqual(["r9"]);
		expect(rules.editing).toBeNull();
	});
	test("a mail source's address", () => {
		expect(sourceAddress({ kind: "mail", address: "support" }, "in.example")).toBe("support@in.example");
		expect(sourceAddress({ kind: "ci", address: null }, "in.example")).toBeNull();
	});
});

describe("ask", () => {
	test("Looking at: newest source first, dropped chips are left out until sent", () => {
		const r = new AskContextRegistry();
		r.set("files.selection", [{ ref: "file:a.md", label: "a.md" }]);
		const off = r.set("inbox.thread", [{ ref: "inbox:t1", label: "Retry" }, { ref: "item:ENG-1", label: "ENG-1" }]);
		expect(r.chips().map((c) => c.ref)).toEqual(["inbox:t1", "item:ENG-1", "file:a.md"]);
		r.drop("inbox:t1");
		expect(r.lookingAt().map((c) => c.ref)).toEqual(["item:ENG-1", "file:a.md"]);
		r.reset();
		expect(r.lookingAt()).toHaveLength(3);
		off();
		expect(r.sources).toEqual(["files.selection"]);
	});
	test("the question names what it is about", () => {
		const body = askBody("what is left?", [{ ref: "item:ENG-1", label: "Fix [login]" }]);
		expect(body).toBe("@claude what is left?\n\nAbout [[item:ENG-1]](Fix login)");
		expect(plainBody(body)).toBe("@claude what is left?\n\nAbout Fix login");
	});
});
