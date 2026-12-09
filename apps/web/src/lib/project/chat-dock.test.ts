// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { CHAT_BOTTOM, dockHeight, readChatDock } from "./chat-dock.ts";

describe("the project chat docked at the bottom", () => {
	test("takes its share of the pane until it is dragged, within its lowest and 85 %", () => {
		expect(dockHeight(1000, null)).toBe(620);
		expect(dockHeight(1000, 900)).toBe(850);
		expect(dockHeight(1000, 50)).toBe(CHAT_BOTTOM.min);
		expect(dockHeight(0, null)).toBe(CHAT_BOTTOM.min);
	});

	test("a 1440×900 window's project body gives the messages room: more than its lowest; a short pane keeps some work in view", () => {
		expect(dockHeight(640, null)).toBeGreaterThanOrEqual(CHAT_BOTTOM.min);
		expect(dockHeight(640, 200)).toBe(CHAT_BOTTOM.min);
		// A short pane keeps a strip of the work above the chat.
		expect(dockHeight(300, null)).toBe(255);
		expect(dockHeight(300, 400)).toBe(255);
	});

	test("what was kept reads back, and nothing odd does", () => {
		expect(readChatDock(JSON.stringify({ height: 400, folded: true }))).toEqual({ height: 400, folded: true });
		expect(readChatDock(JSON.stringify({ height: 20, folded: "yes" }))).toEqual({ height: null, folded: false });
		expect(readChatDock("{")).toEqual({ height: null, folded: false });
	});
});
