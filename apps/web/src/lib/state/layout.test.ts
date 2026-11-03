// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as Layout from "./layout.svelte.ts";

/*
 * The chat column's width: the size a person dragged it to must hold, and a small window must fit the column without
 * losing that choice.
 */

let chatDockWidth: typeof Layout.chatDockWidth;
let chatDocks: typeof Layout.chatDocks;
let COMPACT_BELOW: typeof Layout.COMPACT_BELOW;
let navSidebarWidth: typeof Layout.navSidebarWidth;
let NAV_SIDEBAR: typeof Layout.NAV_SIDEBAR;
let CHAT_DOCK: typeof Layout.CHAT_DOCK;
let docPanelWidth: typeof Layout.docPanelWidth;
let DOC_PANEL: typeof Layout.DOC_PANEL;
let chatFloatWidth: typeof Layout.chatFloatWidth;
let chatFloatHeight: typeof Layout.chatFloatHeight;

beforeAll(async () => {
	({ chatDockWidth, chatDocks, COMPACT_BELOW, CHAT_DOCK, navSidebarWidth, NAV_SIDEBAR, docPanelWidth, DOC_PANEL, chatFloatWidth, chatFloatHeight } = await import("./layout.svelte.ts"));
});

describe("the chat column's width", () => {
	test("a new browser: the default width", () => {
		expect(chatDockWidth(1400)).toBe(CHAT_DOCK.width);
		expect(CHAT_DOCK.width).toBe(460);
	});

	test("the size dragged to is used", () => {
		expect(chatDockWidth(1400, { dockWidth: 500 })).toBe(500);
		expect(chatDockWidth(1400, { dockWidth: 360 })).toBe(360);
	});

	test("never more than two fifths of the row, nor than its maximum", () => {
		expect(chatDockWidth(1400, { dockWidth: 900 })).toBe(560);
		expect(chatDockWidth(1000)).toBe(400);
		expect(chatDockWidth(2400, { dockWidth: 900 })).toBe(CHAT_DOCK.max);
	});

	test("never below the minimum, however small the row", () => {
		expect(chatDockWidth(1400, { dockWidth: 100 })).toBe(CHAT_DOCK.min);
		expect(chatDockWidth(400)).toBe(CHAT_DOCK.min);
		expect(chatDockWidth(0)).toBe(CHAT_DOCK.min);
	});

	test("it is a column only where the window has room for both", () => {
		expect(chatDocks(COMPACT_BELOW)).toBe(true);
		expect(chatDocks(COMPACT_BELOW - 1)).toBe(false);
	});
});

describe("the left sidebar's width", () => {
	test("the default, or what it was dragged to, within its bounds", () => {
		expect(NAV_SIDEBAR.width).toBe(272);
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

describe("a canvas's floating chat box", () => {
	test("as wide as the column would be, the width dragged to included", () => {
		expect(chatFloatWidth(1440, 1168)).toBe(460);
		expect(chatFloatWidth(1440, 1168, { dockWidth: 540 })).toBe(540);
		expect(chatFloatWidth(1440, 1168, { dockWidth: 900 })).toBe(576);
	});

	test("never wider than the frame less 12px each side", () => {
		expect(chatFloatWidth(400, 340)).toBe(316);
		expect(chatFloatWidth(800, 800)).toBe(320);
	});

	test("up to 640px tall, below the toolbar row", () => {
		expect(chatFloatHeight(900)).toBe(640);
		expect(chatFloatHeight(600)).toBe(600 - 48 - 24);
	});

	test("a short frame: never taller than the frame less its gaps", () => {
		expect(chatFloatHeight(240)).toBe(200);
		expect(chatFloatHeight(150)).toBe(126);
	});
});
