// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as Layout from "./layout.svelte.ts";

/*
 * The chat panel's width decides how much of the canvas the frame keeps free (`--chat-cover`): the size a person
 * dragged it to must hold, and a small window must fit the panel without losing that choice.
 */

let chatWidth: typeof Layout.chatWidth;
let chatCover: typeof Layout.chatCover;
let CHAT_PANEL: typeof Layout.CHAT_PANEL;

beforeAll(async () => {
	({ chatWidth, chatCover, CHAT_PANEL } = await import("./layout.svelte.ts"));
});

describe("the chat panel's width", () => {
	test("a new browser: 440 open, 640 expanded, nothing while minimised", () => {
		expect(chatWidth("open", 1400)).toBe(440);
		expect(chatWidth("expanded", 1400)).toBe(640);
		expect(chatCover("open", 1400)).toBe(440 + 2 * CHAT_PANEL.margin);
		expect(chatCover("expanded", 1400)).toBe(640 + 2 * CHAT_PANEL.margin);
		expect(chatCover("minimised", 1400)).toBe(0);
		expect(chatCover("open", 0)).toBe(0);
	});

	test("the size dragged to is used, each mode its own", () => {
		const size = { width: 500, height: 600, expandedWidth: 800 };
		expect(chatWidth("open", 1400, size)).toBe(500);
		expect(chatWidth("expanded", 1400, size)).toBe(800);
		expect(chatCover("open", 1400, size)).toBe(516);
		expect(chatCover("minimised", 1400, size)).toBe(0);
		// Only the open width was dragged: expanded keeps its default.
		expect(chatWidth("expanded", 1400, { width: 360 })).toBe(640);
	});

	test("expanded is never narrower than open", () => {
		expect(chatWidth("expanded", 1400, { width: 700 })).toBe(700);
		expect(chatWidth("expanded", 1400, { width: 700, expandedWidth: 500 })).toBe(700);
	});

	test("never below the minimum, never wider than the view leaves room for", () => {
		expect(chatWidth("open", 1400, { width: 100 })).toBe(CHAT_PANEL.min.width);
		expect(chatWidth("open", 400)).toBe(400 - 2 * CHAT_PANEL.margin);
		expect(chatWidth("expanded", 600, { expandedWidth: 2000 })).toBe(600 - 2 * CHAT_PANEL.margin);
		expect(chatCover("open", 400, { width: 900 })).toBe(400);
		// Narrower than the minimum itself: the view wins.
		expect(chatWidth("open", 300)).toBe(300 - 2 * CHAT_PANEL.margin);
		expect(chatWidth("open", 10)).toBe(0);
	});
});
