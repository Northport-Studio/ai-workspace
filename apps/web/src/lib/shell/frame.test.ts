// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Preferences } from "@yard/shared/contract";
import { shellMode } from "#lib/breakpoints.ts";
import { BOTTOM, clampBottom, clampRightPanel, clampSidebar, FRAME_KEY, migrateFrame, readShellPrefs, RIGHT_PANEL, SHELL_KEY, ShellFrame, SIDEBAR } from "./frame.svelte.ts";

function memory(seed: Record<string, string> = {}) {
	const data = new Map(Object.entries(seed));
	return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

function prefs(value: Preferences = {}) {
	const listeners: ((v: Preferences) => void)[] = [];
	const sent: Preferences[] = [];
	return {
		value,
		sent,
		update(change: Preferences) {
			sent.push(change);
			this.value = { ...this.value, ...change };
		},
		onLoad(fn: (v: Preferences) => void) {
			listeners.push(fn);
			return () => {};
		},
		load(v: Preferences) {
			this.value = v;
			for (const fn of listeners) fn(v);
		},
	};
}

describe("shell frame", () => {
	test("widths are kept in range", () => {
		expect(clampSidebar(10)).toBe(SIDEBAR.min);
		expect(clampSidebar(9000)).toBe(SIDEBAR.max);
		expect(clampSidebar(250.4)).toBe(250);
		expect(clampRightPanel(100)).toBe(RIGHT_PANEL.min);
		expect(clampRightPanel(1000)).toBe(RIGHT_PANEL.max);
		expect(clampBottom(50)).toBe(BOTTOM.min);
		expect(clampBottom(900, 600)).toBe(600 - BOTTOM.kept);
	});

	test("the layout changes at 1100, 900 and 640", () => {
		expect(shellMode(1440)).toBe("wide");
		expect(shellMode(1100)).toBe("wide");
		expect(shellMode(1099)).toBe("rail");
		expect(shellMode(899)).toBe("overlay");
		expect(shellMode(639)).toBe("phone");
	});

	test("the old workspace frame carries over", () => {
		expect(migrateFrame({ sidebarOpen: false, sidebarWidth: 480, panel: "terminal", panelHeight: 300, chatSize: { dockWidth: 460 }, chatCollapsed: true })).toEqual({
			sidebarOpen: false,
			sidebarWidth: SIDEBAR.max,
			bottomOpen: true,
			bottomHeight: 300,
			rightPanel: { chat: { open: false, width: 460 } },
		});
		expect(migrateFrame(null)).toEqual({});
		expect(migrateFrame({ docPanelWidth: 400 })).toEqual({});
	});

	test("a stored frame of the wrong shape is dropped field by field", () => {
		expect(readShellPrefs({ sidebarWidth: "wide", sidebarOpen: true, rail: { hidden: ["photos", 3] }, rightPanel: { items: { open: true, width: 9999, tab: 1 } }, lastScope: { o1: "ACME", o2: 4 } })).toEqual({
			sidebarOpen: true,
			rail: { hidden: ["photos"] },
			rightPanel: { items: { open: true, width: RIGHT_PANEL.max } },
			lastScope: { o1: "ACME" },
		});
		expect(readShellPrefs("nope")).toEqual({});
	});

	test("a browser new to the shell starts from yard:frame and remembers it as yard:shell", () => {
		const storage = memory({ [FRAME_KEY]: JSON.stringify({ sidebarOpen: false, sidebarWidth: 300 }) });
		const frame = new ShellFrame({ prefs: prefs(), storage, width: () => 1440 });
		expect(frame.sidebarOpen).toBe(false);
		expect(frame.sidebarWidth).toBe(300);
		expect(JSON.parse(storage.data.get(SHELL_KEY)!)).toEqual({ sidebarOpen: false, sidebarWidth: 300 });
		// The old keys are read once and forgotten.
		expect(storage.data.has(FRAME_KEY)).toBe(false);
	});

	test("the old shell switch is forgotten; a browser that has its frame drops the old frame too", () => {
		const storage = memory({ "yard:shell-flag": "old", [FRAME_KEY]: JSON.stringify({ sidebarWidth: 300 }), [SHELL_KEY]: JSON.stringify({ sidebarWidth: 220 }) });
		const frame = new ShellFrame({ prefs: prefs(), storage, width: () => 1440 });
		expect(frame.sidebarWidth).toBe(220);
		expect([...storage.data.keys()]).toEqual([SHELL_KEY]);
	});

	test("the account copy wins once it is read; changes go to both", () => {
		const storage = memory({ [SHELL_KEY]: JSON.stringify({ sidebarWidth: 220 }) });
		const account = prefs();
		const frame = new ShellFrame({ prefs: account, storage, width: () => 1440 });
		expect(frame.sidebarWidth).toBe(220);
		account.load({ shell: { sidebarWidth: 320, rail: { hidden: ["photos"] } } });
		expect(frame.sidebarWidth).toBe(320);
		expect(frame.hiddenRail).toEqual(["photos"]);
		frame.setRailHidden("code", true);
		frame.setSidebarWidth(5000);
		expect(frame.sidebarWidth).toBe(SIDEBAR.max);
		expect(account.value.shell?.rail?.hidden).toEqual(["photos", "code"]);
		expect(JSON.parse(storage.data.get(SHELL_KEY)!).sidebarWidth).toBe(SIDEBAR.max);
		frame.setRailHidden("photos", false);
		expect(frame.hiddenRail).toEqual(["code"]);
	});

	test("a page that takes the whole room folds the sidebar into a flyout until it goes; the choice is kept", () => {
		const frame = new ShellFrame({ prefs: prefs(), storage: memory(), width: () => 1440 });
		const off = frame.takeFullPage();
		expect(frame.sidebarDocked).toBe(false);
		frame.toggleSidebar();
		expect([frame.flyout, frame.sidebarOpen]).toEqual([true, true]);
		off();
		expect([frame.flyout, frame.sidebarDocked]).toEqual([false, true]);
	});

	test("Mod+\\ folds the sidebar when wide and opens the flyout when narrow", () => {
		let width = 1440;
		const frame = new ShellFrame({ prefs: prefs(), storage: memory(), width: () => width });
		expect(frame.sidebarDocked).toBe(true);
		frame.toggleSidebar();
		expect(frame.sidebarOpen).toBe(false);
		expect(frame.sidebarShown).toBe(false);
		frame.toggleSidebar();
		width = 1000;
		expect(frame.sidebarDocked).toBe(false);
		frame.toggleSidebar();
		expect(frame.flyout).toBe(true);
		expect(frame.sidebarShown).toBe(true);
		expect(frame.sidebarOpen).toBe(true);
	});

	test("features off (spec D5): preview goes, the sidebar always stays and Mod+\\ still folds it", () => {
		const width = 1440;
		const frame = new ShellFrame({ prefs: prefs(), storage: memory(), width: () => width });
		expect(frame.parts).toEqual({ preview: true });
		// Photos is off until the server says otherwise, so it never shows for a moment.
		expect([...frame.featuresOff]).toEqual(["photos"]);
		frame.setFeaturesOff(["preview", "insights"]);
		expect(frame.parts).toEqual({ preview: false });
		expect(frame.featuresOff.has("insights")).toBe(true);
		expect(frame.sidebarDocked).toBe(true);
		frame.toggleSidebar();
		expect(frame.sidebarOpen).toBe(false);
		frame.toggleSidebar();
		frame.setFeaturesOff([]);
		expect(frame.parts).toEqual({ preview: true });
		expect(frame.sidebarDocked).toBe(true);
	});

	test("right panels are per app, with defaults", () => {
		const frame = new ShellFrame({ prefs: prefs(), storage: memory(), width: () => 1440 });
		expect(frame.rightPanel("items")).toEqual({ open: false, tab: null, width: RIGHT_PANEL.width });
		frame.setRightPanel("items", { open: true, width: 10 });
		expect(frame.rightPanel("items")).toEqual({ open: true, tab: null, width: RIGHT_PANEL.min });
		expect(frame.rightPanel("docs").open).toBe(false);
	});

	test("the last scope is kept per org", () => {
		const account = prefs();
		const frame = new ShellFrame({ prefs: account, storage: memory(), width: () => 1440 });
		expect(frame.lastScopeOf("o1")).toBeNull();
		frame.rememberScope("o1", "ACME");
		frame.rememberScope("o2", "all");
		expect(frame.lastScopeOf("o1")).toBe("ACME");
		expect(account.value.shell?.lastScope).toEqual({ o1: "ACME", o2: "all" });
	});

});
