// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { UnreadItemDto } from "@yard/shared/contract";
import type { NavKindSection } from "@yard/shared/ui";
import { keyOfRow, withUnread } from "./unread-section.ts";

const item = (key: string, unread: boolean, mentions = 0, title = ""): UnreadItemDto => ({ key, title, reason: "owner", unread, mentions, changedAt: null });
const sections = (): NavKindSection[] => [
	{ id: "active", label: "Active", items: [{ id: "ctr_1", title: "Bulk select", href: "/c/bulk", icon: "layers", kind: "project" }] },
	{ id: "messages", label: "Messages", items: [] },
	{ id: "docs", label: "Docs", items: [{ id: "doc_brief", title: "Brief", href: "/docs/doc_brief", icon: "file-text" }, { id: "doc_other", title: "Other", href: "/docs/doc_other", icon: "file-text" }] },
];

describe("unread in the sidebar", () => {
	test("rows of followed things are bold while unread (with an @ count), muted once read; others are left as they are", () => {
		const out = withUnread(sections(), [item("project:ctr_1", false), item("doc:doc_brief", true, 2)], "/a/w/b", null);
		expect(out[0]!.items[0]).toMatchObject({ unread: false });
		expect(out[2]!.items[0]).toMatchObject({ unread: true, mentions: 2 });
		expect(out[2]!.items[1]!.unread).toBeUndefined();
		expect(out.some((s) => s.id === "unread")).toBe(false);
	});

	test("unread tasks and cycles no section shows get an Unread section after Messages", () => {
		const out = withUnread(sections(), [item("task:tsk_1", true, 1, "T-1 Copy"), item("cycle:cyc_1", false, 0, "Week 49")], "/a/w/b", "task:tsk_1");
		expect(out.map((s) => s.id)).toEqual(["active", "messages", "unread", "docs"]);
		expect(out[2]!.items).toEqual([expect.objectContaining({ id: "task:tsk_1", title: "T-1 Copy", href: "/a/w/b/plan?ref=task%3Atsk_1", unread: true, mentions: 1, current: true })]);
	});

	test("which rows stand for something a person follows", () => {
		expect(keyOfRow({ id: "ctr_1", kind: "project" })).toBe("project:ctr_1");
		expect(keyOfRow({ id: "doc_1" })).toBe("doc:doc_1");
		expect(keyOfRow({ id: "doc_1@pin", kind: "doc" })).toBe("doc:doc_1");
		expect(keyOfRow({ id: "monitors", kind: "monitor" })).toBeNull();
	});
});
