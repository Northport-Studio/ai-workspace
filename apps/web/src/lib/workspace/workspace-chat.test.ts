// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import { roomOf } from "#lib/chat/chat-room.ts";
import { placeOf } from "./places.ts";
import { chatTitleOf, workspaceChatsOf } from "./workspace-chat.svelte.ts";

const now = Date.parse("2026-12-12T12:00:00Z");
function chat(id: string, over: Partial<ChatSummaryDto> = {}): ChatSummaryDto {
	return { id, workspaceId: "ws", containerId: null, owner: { id: "me", name: "Me" }, kind: "main", forkedFrom: null, blockId: null, sheetId: null, blockTitle: null, docId: null, scope: "workspace", title: `Chat ${id}`, status: "idle", messages: 2, lastActivityAt: "2026-12-12T11:00:00Z", createdAt: "2026-12-12T10:00:00Z", ...over } as ChatSummaryDto;
}

describe("workspace chat", () => {
	test("History lists this person's workspace chats with something in them, newest first", () => {
		const list = [
			chat("a"),
			chat("b", { lastActivityAt: "2026-12-12T11:30:00Z", status: "running", messages: 1 }),
			chat("doc", { docId: "doc_123456", scope: "doc" }),
			chat("block", { blockId: "blk", scope: "prototype" }),
			chat("research", { sheetId: "sh", scope: "investigation" }),
			chat("project", { containerId: "c1", scope: "project" }),
			chat("theirs", { owner: { id: "them", name: "Them" } }),
			chat("child", { kind: "child" }),
			chat("empty", { messages: 0 }),
		];
		const entries = workspaceChatsOf(list, "me", now);
		expect(entries.map((entry) => entry.id)).toEqual(["b", "a"]);
		expect(entries[0]).toMatchObject({ title: "Chat b", working: true });
		expect(entries[0]!.detail.startsWith("1 message · ")).toBe(true);
		expect(entries[1]!.detail.startsWith("2 messages · ")).toBe(true);
	});

	test("a new chat is named from its first line", () => {
		expect(chatTitleOf("\n  Add a ticket for the login bug\nand more")).toBe("Add a ticket for the login bug");
		expect(chatTitleOf("   ")).toBe("New chat");
		expect(chatTitleOf("x".repeat(120))).toHaveLength(80);
	});

	test("its page is a place, and its room says what the agent does", () => {
		expect(placeOf("/o/w/acme/chat", "/o/w/acme")).toBe("chat");
		const room = roomOf({ workspace: { name: "Acme" }, log: { blockId: "workspace-chat", kind: "chat", title: "Plan the release" } });
		expect(room.tag).toBe("Workspace chat");
		expect(room.name).toBe("Plan the release");
		expect(room.placeholder).toContain("add tickets");
		expect(room.intro).toContain("tickets, projects, mods or research");
	});
});
