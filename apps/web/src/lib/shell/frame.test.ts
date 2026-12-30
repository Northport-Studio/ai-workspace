// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Preferences } from "@yard/shared/contract";
import { shellMode } from "#lib/breakpoints.ts";
import { FRAME_KEY } from "#lib/state/layout.svelte.ts";
import { BOTTOM, clampBottom, clampRightPanel, clampSidebar, migrateFrame, readShellFlag, readShellPrefs, RIGHT_PANEL, SHELL_FLAG_KEY, SHELL_KEY, ShellFrame, shellFlag, SIDEBAR } from "./frame.svelte.ts";

function memory(seed: Record<string, string> = {}) {
	const data = new Map(Object.entries(seed));
	return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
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
		// The old key stays for the old frame.
		expect(storage.data.has(FRAME_KEY)).toBe(true);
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

	test("the sidebar mod off (featuresOff has sidebar): no sidebar, docked or flyout, and Mod+\\ does nothing", () => {
		let width = 1440;
		const frame = new ShellFrame({ prefs: prefs(), storage: memory(), width: () => width });
		expect(frame.parts).toMatchObject({ sidebar: true, composer: true, preview: true });
		frame.setFeaturesOff(["sidebar", "composer"]);
		expect(frame.parts).toMatchObject({ sidebar: false, composer: false, preview: true });
		expect(frame.sidebarDocked).toBe(false);
		frame.toggleSidebar();
		expect(frame.sidebarOpen).toBe(true);
		width = 1000;
		frame.toggleSidebar();
		expect(frame.flyout).toBe(false);
		expect(frame.sidebarShown).toBe(false);
		frame.setFeaturesOff([]);
		width = 1440;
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

	test("the shell=pane flag: the address, then this browser, then the account; on by default", () => {
		expect(shellFlag(null, null, undefined)).toBe(true);
		expect(shellFlag(null, null, false)).toBe(false);
		expect(shellFlag(null, null, true)).toBe(true);
		expect(shellFlag(null, "old", true)).toBe(false);
		expect(shellFlag("pane", "old", false)).toBe(true);
		expect(shellFlag("old", "pane", true)).toBe(false);
		const storage = memory();
		expect(readShellFlag("pane", storage, false)).toBe(true);
		expect(storage.data.get(SHELL_FLAG_KEY)).toBe("pane");
		expect(readShellFlag(null, storage, false)).toBe(true);
		expect(readShellFlag("old", storage, true)).toBe(false);
		expect(readShellFlag(null, storage, true)).toBe(false);
	});
});
