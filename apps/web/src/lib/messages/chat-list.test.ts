// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto } from "@yard/shared/contract";
import { chatList, placeBoxes } from "./chat-list.ts";

const conversation = (id: string, kind: ConversationDto["kind"], name: string, unread = 0, at = "2026-12-01T10:00:00Z", muted = false): ConversationDto => ({ id, workspaceId: "w", kind, name, containerId: null, members: [], lastSeq: unread, lastReadSeq: 0, unread, muted, lastMessageAt: at, createdAt: at });

describe("the chat list", () => {
	const tabs = [
		{ key: "project:pricing", label: "Pricing page", href: "/c/pricing" },
		{ key: "doc:d1", label: "Spec", href: "/docs/d1" },
		{ key: "project:billing", label: "Billing", href: "/c/billing" },
	];

	test("lists the open projects with the pane each is in", () => {
		const list = chatList({ tabs, panes: [{ id: "p1", tabs: ["project:pricing", "doc:d1"] }, { id: "p2", tabs: ["project:billing"] }], focused: "p1", conversations: [] });
		expect(list.projects.map((p) => [p.slug, p.pane?.label])).toEqual([
			["pricing", "This pane"],
			["billing", "Pane 2"],
		]);
	});

	test("with one pane, a project row names no pane", () => {
		const list = chatList({ tabs, panes: [{ id: "p1", tabs: tabs.map((t) => t.key) }], focused: "p1", conversations: [] });
		expect(list.projects.every((p) => p.pane === null)).toBe(true);
	});

	test("people and groups, unread first, and a muted one does not count", () => {
		const list = chatList({
			tabs: [],
			panes: [],
			focused: null,
			conversations: [conversation("a", "dm", "Priya", 0, "2026-12-03T00:00:00Z"), conversation("b", "dm", "Sam", 2), conversation("c", "channel", "launch", 3, undefined, true), conversation("d", "project", "Pricing", 5)],
		});
		expect(list.people.map((p) => p.label)).toEqual(["Sam", "Priya"]);
		expect(list.groups.map((g) => [g.label, g.unread])).toEqual([["#launch", 0]]);
		expect(list.unread).toBe(2);
	});
});

describe("chat boxes", () => {
	const boxes = ["a", "b", "c", "d", "e"].map((id) => ({ id, minimised: false }));

	test("as many as fit side by side, four at most; the rest are tabs", () => {
		expect(placeBoxes(boxes, 2400)).toEqual({ shown: ["a", "b", "c", "d"], tabs: ["e"] });
		expect(placeBoxes(boxes, 800)).toEqual({ shown: ["a", "b"], tabs: ["c", "d", "e"] });
		expect(placeBoxes(boxes, 300).shown).toEqual([]);
	});

	test("a box minimised by hand stays a tab", () => {
		expect(placeBoxes([{ id: "a", minimised: true }, { id: "b", minimised: false }], 2400)).toEqual({ shown: ["b"], tabs: ["a"] });
	});
});
