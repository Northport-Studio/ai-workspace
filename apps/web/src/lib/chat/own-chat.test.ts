// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ownShownChat } from "./own-chat.ts";

const chats = [
	{ id: "a", owner: { id: "me" } },
	{ id: "b", owner: { id: "me" } },
	{ id: "c", owner: { id: "them" } },
];

describe("ownShownChat", () => {
	test("the shown chat when it is this person's own, even when it is not their newest", () => {
		expect(ownShownChat(chats, "a", "b", "me")).toBe("a");
	});
	test("their newest chat when someone else's is shown", () => {
		expect(ownShownChat(chats, "c", "b", "me")).toBe("b");
	});
	test("their newest chat when nothing is shown", () => {
		expect(ownShownChat(chats, null, "b", "me")).toBe("b");
		expect(ownShownChat(chats, "gone", null, "me")).toBeNull();
	});
});
