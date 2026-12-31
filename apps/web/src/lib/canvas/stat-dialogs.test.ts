// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { STAT_ADD_BUTTON, statFormHangs } from "./stat-dialogs.ts";

const source = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("Add, then Stat", () => {
	test("the board mounts the stat dialogs, which open the form in StatFormHost", () => {
		expect(source("WorkspaceCanvas.svelte")).toContain("<StatDialogs {canvas} {phone} />");
		const dialogs = source("StatDialogs.svelte");
		expect(dialogs).toContain("<StatFormHost");
		expect(dialogs).toContain("stats.form");
	});

	test("the form hangs from the toolbar's Add button only for a new stat on a wide window", () => {
		const form = { blockId: null as string | null, at: undefined as { x: number; y: number } | undefined };
		expect(statFormHangs(form, false)).toBe(true);
		expect(statFormHangs(form, true)).toBe(false);
		expect(statFormHangs({ ...form, at: { x: 10, y: 20 } }, false)).toBe(false);
		expect(statFormHangs({ ...form, blockId: "b1" }, false)).toBe(false);
		expect(statFormHangs(null, false)).toBe(false);
	});

	test("the Add button it hangs from is the one the toolbar draws", () => {
		expect(STAT_ADD_BUTTON).toBe("[data-canvas-topbar] [data-tool='add']");
		expect(source("WorkspaceCanvas.svelte")).toContain("data-canvas-topbar");
	});
});
