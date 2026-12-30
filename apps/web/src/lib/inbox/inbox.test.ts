// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { InboxRule, InboxRulePreviewResult, InboxThread } from "@yard/shared/contract";
import { AskContextRegistry } from "#lib/ask/ask-context.svelte.ts";
import { askBody, plainBody } from "#lib/ask/ask-panel.svelte.ts";
import { bellItem } from "#lib/shell/notify/inbox-bell.svelte.ts";
import type { InboxClient } from "./inbox-client.ts";
import { belongs, placeThread } from "./inbox.svelte.ts";
import { badgeOf, inboxKey, positionText, stepThread } from "./inbox-model.ts";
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
