// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { conversationLabel, placeMessage, sortConversations } from "./messages.svelte.ts";

const conv = (id: string, lastMessageAt: string | null, createdAt = "2026-12-01T00:00:00Z") => ({ id, kind: "dm", name: id, lastMessageAt, createdAt }) as ConversationDto;
const msg = (id: string, seq: number, body = id) => ({ id, seq, body }) as ConversationMessageDto;

describe("messages", () => {
	test("conversations: the newest message first; one never written in by when it was made", () => {
		const list = sortConversations([conv("a", "2026-12-02T00:00:00Z"), conv("b", null, "2026-12-03T00:00:00Z"), conv("c", "2026-12-04T00:00:00Z")]);
		expect(list.map((c) => c.id)).toEqual(["c", "b", "a"]);
	});

	test("a channel is named with #, a DM by its people", () => {
		expect(conversationLabel({ kind: "channel", name: "launch" })).toBe("#launch");
		expect(conversationLabel({ kind: "dm", name: "Mia Chen" })).toBe("Mia Chen");
	});

	test("a message arriving goes in seq order, and an edit replaces it in place", () => {
		let list = [msg("a", 1), msg("c", 3)];
		list = placeMessage(list, msg("b", 2));
		expect(list.map((m) => m.id)).toEqual(["a", "b", "c"]);
		list = placeMessage(list, msg("b", 2, "edited"));
		expect(list.map((m) => m.body)).toEqual(["a", "edited", "c"]);
		expect(placeMessage(list, msg("d", 4)).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
	});
});
