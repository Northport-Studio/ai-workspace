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
let navSidebarWidth: typeof Layout.navSidebarWidth;
let NAV_SIDEBAR: typeof Layout.NAV_SIDEBAR;
let CHAT_PANEL: typeof Layout.CHAT_PANEL;
let docPanelWidth: typeof Layout.docPanelWidth;
let DOC_PANEL: typeof Layout.DOC_PANEL;

beforeAll(async () => {
	({ chatWidth, chatCover, CHAT_PANEL, navSidebarWidth, NAV_SIDEBAR, docPanelWidth, DOC_PANEL } = await import("./layout.svelte.ts"));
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

describe("the left sidebar's width", () => {
	test("the default, or what it was dragged to, within its bounds", () => {
		expect(navSidebarWidth(1440)).toBe(NAV_SIDEBAR.width);
		expect(navSidebarWidth(1440, 360)).toBe(360);
		expect(navSidebarWidth(1440, 100)).toBe(NAV_SIDEBAR.min);
		expect(navSidebarWidth(2400, 900)).toBe(NAV_SIDEBAR.max);
	});

	test("never more than a third of the row, never under the minimum", () => {
		expect(navSidebarWidth(1200, 480)).toBe(400);
		expect(navSidebarWidth(900, 480)).toBe(300);
		expect(navSidebarWidth(500, 480)).toBe(NAV_SIDEBAR.min);
		// The row is not measured yet: the width asked for is drawn as it is.
		expect(navSidebarWidth(0)).toBe(NAV_SIDEBAR.width);
		expect(navSidebarWidth(0, 360)).toBe(360);
	});
});

describe("the board's right panel's width", () => {
	test("the default follows what it shows; a chosen width holds within its bounds", () => {
		expect(docPanelWidth(1600)).toBe(DOC_PANEL.width);
		expect(docPanelWidth(1600, null, true)).toBe(DOC_PANEL.file);
		expect(docPanelWidth(1600, 600)).toBe(600);
		expect(docPanelWidth(1600, 600, true)).toBe(600);
		expect(docPanelWidth(1600, 100)).toBe(DOC_PANEL.min);
		expect(docPanelWidth(2400, 2000)).toBe(DOC_PANEL.max);
	});
	test("on a narrow board the panel takes three fifths at most, never less than its minimum", () => {
		expect(docPanelWidth(1000, 900)).toBe(600);
		expect(docPanelWidth(400, 900)).toBe(DOC_PANEL.min);
		expect(docPanelWidth(0, 600)).toBe(600);
	});
});
