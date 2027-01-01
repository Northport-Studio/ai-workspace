// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FileCopies, FileCopy, FilePin } from "@yard/shared/contract";
import { keepLabel, revealLabel, thisMachine } from "#lib/desktop/this-machine.ts";
import { parseFileFilter } from "./filters.ts";
import { filterRows, toRow } from "./listing.ts";
import { keepChoices, keptHere, pinHolds, rowSync } from "./sync.ts";
import { ProjectCopies } from "./sync.svelte.ts";
import { chipsOf, withSearch, withSync } from "./toolbar.ts";

const copy = (machineId: string, state: FileCopy["state"], over: Partial<FileCopy> = {}): FileCopy => ({ machineId, name: machineId, role: "on_demand", home: false, online: true, state, label: state, ...over });
const pin = (machineId: string, path: string): FilePin => ({ machineId, path });
const row = (path: string, dir = false) => toRow({ path, name: path.split("/").at(-1)!, dir, size: 1, mtimeMs: 1 });

describe("Keep on this Mac in the Sync column", () => {
	const copies = [copy("mbp", "on_demand", { name: "ana-mbp" }), copy("box", "on_demand")];
	const pins = [pin("mbp", "photos/2026")];

	test("a Keep holds its path and what is under it, not a sibling with the same start", () => {
		expect(pinHolds("photos/2026", "photos/2026")).toBe(true);
		expect(pinHolds("photos/2026", "photos/2026/a.jpg")).toBe(true);
		expect(pinHolds("photos/2026", "photos/2026-old")).toBe(false);
	});

	test("on this machine a kept row reads Kept; the others keep the folder's state", () => {
		expect(rowSync("photos/2026/a.jpg", copies, pins, "mbp")).toMatchObject({ key: "kept", icon: "pin", label: "Kept" });
		expect(rowSync("notes.md", copies, pins, "mbp")).toMatchObject({ key: "ondemand", label: "On demand" });
		// Another machine's Keep is not this one's.
		expect(rowSync("photos/2026/a.jpg", copies, pins, "box")?.key).toBe("ondemand");
	});

	test("on the web, which has no machine, a Keep anywhere shows with the machine's name", () => {
		expect(rowSync("photos/2026", copies, pins, null)).toMatchObject({ key: "kept", label: "Kept on ana-mbp" });
	});

	test("the menu's Keep is on only for a Keep on exactly that path, on this machine", () => {
		expect(keptHere("photos/2026", pins, "mbp")).toBe(true);
		expect(keptHere("photos/2026/a.jpg", pins, "mbp")).toBe(false);
		expect(keptHere("photos/2026", pins, null)).toBe(false);
	});

	test("on the web, Keep downloaded on offers the computers the caller may set up, each on or off (wave 19)", () => {
		const machines = [
			{ id: "mbp", name: "ana-mbp", kind: "computer", canManage: true },
			{ id: "imac", name: "Office iMac", kind: "computer", canManage: true },
			{ id: "lee", name: "lee-mbp", kind: "computer", canManage: false },
			{ id: "box", name: "gpu-box", kind: "box", canManage: true },
			{ id: "phone", name: "Ana's phone", kind: "phone", canManage: true },
		];
		expect(keepChoices(machines, "photos/2026", pins)).toEqual([
			{ id: "mbp", name: "ana-mbp", on: true },
			{ id: "imac", name: "Office iMac", on: false },
		]);
		// A Keep on the folder is not one on a file under it: the menu toggles exactly that path.
		expect(keepChoices(machines, "photos/2026/a.jpg", pins).map((c) => c.on)).toEqual([false, false]);
		expect(keepChoices([], "photos/2026", pins)).toEqual([]);
	});
});

describe("the Sync chip and sync: words", () => {
	test("sync: reads a known state and leaves an unknown one as text", () => {
		expect(parseFileFilter("sync:kept plan").sync).toBe("kept");
		expect(parseFileFilter("sync:nope").sync).toBeNull();
		expect(parseFileFilter("sync:nope").text).toBe("sync:nope");
	});

	test("the chip writes and clears the word, and typing keeps it", () => {
		expect(withSync("plan", "ondemand")).toBe("plan sync:ondemand");
		expect(withSync("plan sync:ondemand", null)).toBe("plan");
		expect(chipsOf("sync:kept")).toMatchObject({ sync: "Kept", syncOn: "kept" });
		expect(chipsOf("")).toMatchObject({ sync: "any", syncOn: null });
		expect(withSearch("sync:kept", "draft")).toBe("draft sync:kept");
	});

	test("filterRows keeps the rows in that state", () => {
		const rows = [row("photos/2026", true), row("notes.md")];
		const syncOf = (path: string) => (pinHolds("photos/2026", path) ? ("kept" as const) : ("ondemand" as const));
		expect(filterRows(rows, "sync:kept", new Set(), Date.now(), syncOf).map((r) => r.path)).toEqual(["photos/2026"]);
		expect(filterRows(rows, "sync:ondemand", new Set(), Date.now(), syncOf).map((r) => r.path)).toEqual(["notes.md"]);
		// Nothing known yet: a sync: filter keeps nothing rather than everything.
		expect(filterRows(rows, "sync:kept")).toEqual([]);
	});
});

describe("ProjectCopies' Keeps", () => {
	test("reads the Keeps with the copies and takes the copies the toggle answers", async () => {
		const calls: unknown[] = [];
		const answer = (pins: FilePin[]): FileCopies => ({ path: "a", copies: [copy("mbp", "on_demand")], pins });
		const client = {
			copies: async () => answer([]),
			keep: async (_project: string, body: { machineId: string; path: string; keep: boolean }) => {
				calls.push(body);
				return answer(body.keep ? [pin(body.machineId, body.path)] : []);
			},
		};
		const state = new ProjectCopies(() => "prj", { client });
		await state.load("a");
		expect(state.pins).toEqual([]);
		expect(await state.keep("mbp", "photos", true)).toBeNull();
		expect(state.pins).toEqual([pin("mbp", "photos")]);
		expect(calls).toEqual([{ machineId: "mbp", path: "photos", keep: true }]);
		expect(state.keeping).toBeNull();
	});

	test("a refused Keep gives its words and leaves the Keeps as they were", async () => {
		const client = { copies: async (): Promise<FileCopies> => ({ path: "a", copies: [], pins: [] }), keep: async (): Promise<FileCopies> => Promise.reject(new Error("A phone keeps no copies.")) };
		const state = new ProjectCopies(() => "prj", { client });
		await state.load("a");
		expect(await state.keep("iph", "photos", true)).toContain("phone");
		expect(state.pins).toEqual([]);
	});
});

describe("this machine", () => {
	test("is the desktop app's window's, and nothing on the web", () => {
		expect(thisMachine({})).toBeNull();
		expect(thisMachine({ __YARD_DESKTOP__: { machineId: null, os: "macos" } })).toBeNull();
		const mac = thisMachine({ __YARD_DESKTOP__: { machineId: "run_1", os: "macos" } });
		expect(mac).toEqual({ id: "run_1", os: "macos" });
		expect(keepLabel(mac)).toBe("Keep on this Mac");
		expect(revealLabel(mac)).toBe("Show in Finder");
		expect(keepLabel({ id: "x", os: "linux" })).toBe("Keep on this computer");
		expect(revealLabel({ id: "x", os: "windows" })).toBe("Show in Explorer");
	});
});
