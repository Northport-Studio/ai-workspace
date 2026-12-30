// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ConversationMessageDto } from "@yard/shared/contract";
import { ChannelSearch } from "./channel-search.svelte.ts";
import { mergePins, messagePlace, searchSnippet } from "./chat-model.ts";

const msg = (over: Partial<ConversationMessageDto>): ConversationMessageDto => ({
	id: "m",
	conversationId: "c",
	seq: 1,
	author: { id: "u-a", name: "Alex", image: null },
	body: "hi",
	attachments: [],
	threadRootId: null,
	alsoInChannel: false,
	replies: 0,
	reactions: [],
	byAgent: false,
	agent: null,
	proposal: null,
	pinnedAt: null,
	editedAt: null,
	deletedAt: null,
	createdAt: "2026-12-30T09:00:00Z",
	...over,
});

describe("channel pins (W36)", () => {
	test("the API's pins show though not loaded; a loaded copy wins, so an unpin or a new pin shows at once", () => {
		const old = msg({ id: "old", seq: 1, pinnedAt: "2026-01-02T00:00:00Z" });
		const gone = msg({ id: "gone", seq: 2, pinnedAt: "2026-02-02T00:00:00Z" });
		const loaded = [msg({ id: "gone", seq: 2, pinnedAt: null }), msg({ id: "new", seq: 90, pinnedAt: "2026-12-30T00:00:00Z" }), msg({ id: "plain", seq: 91 })];
		expect(mergePins([old, gone], loaded).map((m) => m.id)).toEqual(["new", "old"]);
		expect(mergePins([], [])).toEqual([]);
	});

	test("a reply only in its thread opens the thread; one also sent to the channel stays in the main line", () => {
		expect(messagePlace(msg({ threadRootId: "root" }))).toEqual({ thread: "root" });
		expect(messagePlace(msg({ threadRootId: "root", alsoInChannel: true }))).toEqual({ thread: null });
		expect(messagePlace(msg({}))).toEqual({ thread: null });
	});
});

describe("search in a channel (W36)", () => {
	test("a hit's text is cut around the match", () => {
		const body = `${"word ".repeat(40)}the release date is Friday ${"more ".repeat(40)}`;
		const s = searchSnippet(body, "release", 60);
		expect(s.startsWith("…")).toBe(true);
		expect(s.endsWith("…")).toBe(true);
		expect(s).toContain("release date");
		expect(searchSnippet("short  text\nhere", "text")).toBe("short text here");
	});

	test("typing searches once it stops, Enter at once; an older answer never replaces a newer one; empty clears", async () => {
		const asked: string[] = [];
		const answers = new Map<string, (v: { messages: ConversationMessageDto[]; more: boolean }) => void>();
		const search = new ChannelSearch("c", {
			wait: 5,
			search: (id, q) => {
				asked.push(`${id}:${q}`);
				return new Promise((resolve) => answers.set(q, resolve));
			},
		});
		search.show();
		search.type("rel");
		search.type("release");
		await new Promise((r) => setTimeout(r, 20));
		expect(asked).toEqual(["c:release"]);
		expect(search.loading).toBe(true);

		// Enter asks at once; the newer answer comes first, the older one after it is dropped.
		search.type("release date");
		const pending = search.run();
		expect(asked).toEqual(["c:release", "c:release date"]);
		answers.get("release date")!({ messages: [msg({ id: "new" })], more: false });
		await pending;
		answers.get("release")!({ messages: [msg({ id: "old" })], more: false });
		await new Promise((r) => setTimeout(r, 0));
		expect(search.results.map((m) => m.id)).toEqual(["new"]);
		expect(search.searched).toBe("release date");
		expect(search.loading).toBe(false);

		search.type("  ");
		expect(search.results).toEqual([]);
		expect(search.searched).toBeNull();
		search.close();
		expect(search.open).toBe(false);
		expect(search.query).toBe("");
	});

	test("an error is shown, and the field keeps its text", async () => {
		const search = new ChannelSearch("c", { search: async () => Promise.reject(new Error("Offline")) });
		search.type("x");
		await search.run();
		expect(search.error).toContain("Offline");
		expect(search.query).toBe("x");
	});
});
