import { describe, expect, test } from "bun:test";
import { canvasKey, clock, mediaKey, toolbarMove, viewerKey, zoomLabel, zoomStep } from "./keys.ts";

const k = (key: string, mods: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {}) => ({ key, shiftKey: false, metaKey: false, ctrlKey: false, ...mods });

describe("toolbarMove", () => {
	test("Left/Right wrap, Home/End jump", () => {
		expect(toolbarMove("ArrowRight", 4, 5)).toBe(0);
		expect(toolbarMove("ArrowLeft", 0, 5)).toBe(4);
		expect(toolbarMove("End", 0, 5)).toBe(4);
		expect(toolbarMove("Tab", 0, 5)).toBe(-1);
	});
});

describe("zoom", () => {
	test("steps through the levels and clamps", () => {
		expect(zoomStep(1, 1)).toBe(1.25);
		expect(zoomStep(1, -1)).toBe(0.75);
		expect(zoomStep(1.1, 1)).toBe(1.25);
		expect(zoomStep(4, 1)).toBe(4);
		expect(zoomStep(0.1, -1)).toBe(0.1);
		expect(zoomLabel(1.25)).toBe("125%");
	});
});

describe("canvasKey", () => {
	test("Mod zoom keys, fit and 100%", () => {
		expect(canvasKey(k("=", { metaKey: true }), 1)).toEqual({ kind: "zoom", zoom: 1.25 });
		expect(canvasKey(k("-", { ctrlKey: true }), 1)).toEqual({ kind: "zoom", zoom: 0.75 });
		expect(canvasKey(k("0", { metaKey: true }), 2)).toEqual({ kind: "fit" });
		expect(canvasKey(k("1", { metaKey: true }), 2)).toEqual({ kind: "zoom", zoom: 1 });
	});
	test("arrows nudge 1px, Shift 10px; Esc clears", () => {
		expect(canvasKey(k("ArrowLeft"), 1)).toEqual({ kind: "nudge", dx: -1, dy: 0 });
		expect(canvasKey(k("ArrowDown", { shiftKey: true }), 1)).toEqual({ kind: "nudge", dx: 0, dy: 10 });
		expect(canvasKey(k("Escape"), 1)).toEqual({ kind: "clear" });
		expect(canvasKey(k("a"), 1)).toBeNull();
	});
});

describe("viewerKey", () => {
	test("previous and next wrap; zoom, fit and close", () => {
		expect(viewerKey("ArrowLeft", 0, 3, 1)).toEqual({ kind: "index", index: 2 });
		expect(viewerKey("ArrowRight", 2, 3, 1)).toEqual({ kind: "index", index: 0 });
		expect(viewerKey("ArrowRight", 0, 1, 1)).toBeNull();
		expect(viewerKey("+", 0, 3, 1)).toEqual({ kind: "zoom", zoom: 1.25 });
		expect(viewerKey("0", 0, 3, 2)).toEqual({ kind: "fit", fit: "contain" });
		expect(viewerKey("1", 0, 3, 2)).toEqual({ kind: "fit", fit: "actual" });
		expect(viewerKey("Escape", 0, 3, 1)).toEqual({ kind: "close" });
	});
});

describe("mediaKey and clock", () => {
	test("player keys", () => {
		expect(mediaKey(" ")).toEqual({ kind: "toggle" });
		expect(mediaKey("K")).toEqual({ kind: "toggle" });
		expect(mediaKey("j")).toEqual({ kind: "seek", by: -10 });
		expect(mediaKey("ArrowRight")).toEqual({ kind: "seek", by: 5 });
		expect(mediaKey("m")).toEqual({ kind: "mute" });
		expect(mediaKey("x")).toBeNull();
	});
	test("clock", () => {
		expect(clock(0)).toBe("0:00");
		expect(clock(75.9)).toBe("1:15");
		expect(clock(3725)).toBe("1:02:05");
		expect(clock(Number.NaN)).toBe("0:00");
	});
});
