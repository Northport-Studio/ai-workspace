// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { CHAT_BOTTOM, dockHeight, readChatDock } from "./chat-dock.ts";

describe("the project chat docked at the bottom", () => {
	test("takes its share of the pane until it is dragged, within its lowest and 80 %", () => {
		expect(dockHeight(1000, null)).toBe(450);
		expect(dockHeight(1000, 900)).toBe(800);
		expect(dockHeight(1000, 50)).toBe(CHAT_BOTTOM.min);
		expect(dockHeight(0, null)).toBe(320);
	});

	test("what was kept reads back, and nothing odd does", () => {
		expect(readChatDock(JSON.stringify({ height: 300, folded: true }))).toEqual({ height: 300, folded: true });
		expect(readChatDock(JSON.stringify({ height: 20, folded: "yes" }))).toEqual({ height: null, folded: false });
		expect(readChatDock("{")).toEqual({ height: null, folded: false });
	});
});
