// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto } from "@yard/shared/contract";
import { MESSAGES_SHOWN, messagesSection, newConversationHref, type NewConversation } from "./messages-section.ts";

const conv = (id: string, kind: "dm" | "channel", unread = 0, muted = false) => ({ id, kind, name: id, members: [], unread, muted, createdAt: "2026-12-01T00:00:00Z", lastMessageAt: null }) as unknown as ConversationDto;

describe("the sidebar's Messages section", () => {
	test("unread conversations come first, bold with a count and a dot; read and muted ones are quiet", () => {
		const section = messagesSection([conv("general", "channel"), conv("ana", "dm", 2), conv("noise", "channel", 5, true)], "/a/w/b/inbox", "general");
		expect(section.items.map((i) => i.title)).toEqual(["ana", "general", "noise"]);
		expect(section.items[0]).toMatchObject({ count: 2, unread: true, href: "/a/w/b/inbox?c=ana" });
		expect(section.items[2]).toMatchObject({ count: undefined, unread: false });
		expect(section.items[1]?.current).toBe(true);
	});

	test("shows a few, then All messages", () => {
		const many = Array.from({ length: MESSAGES_SHOWN + 2 }, (_, i) => conv(`c${i}`, "channel"));
		const section = messagesSection(many, "/a/w/b/inbox", null);
		expect(section.items).toHaveLength(MESSAGES_SHOWN);
		expect(section.more).toEqual({ label: "All messages", href: "/a/w/b/inbox" });
		expect(messagesSection([], "/x", null).empty).toBe("No conversations yet");
	});

	test("its heading's + starts a new message, and its ⋯ a direct message or a channel", () => {
		const started: NewConversation[] = [];
		const section = messagesSection([], "/a/w/b/inbox", null, (kind) => started.push(kind));
		expect(section.add?.label).toBe("New message");
		section.add?.onselect();
		expect(section.menu?.map((entry) => entry.label)).toEqual(["New direct message", "New channel"]);
		for (const entry of section.menu ?? []) entry.onselect();
		expect(started).toEqual(["dm", "dm", "channel"]);
		expect(newConversationHref("/a/w/b/inbox", "channel")).toBe("/a/w/b/inbox?new=channel");
	});

	test("without a way to start one, the heading has no +", () => {
		expect(messagesSection([], "/x", null).add).toBeUndefined();
	});
});
