import { describe, expect, test } from "bun:test";
import { cyclePane, resizeKey, splitSizes } from "./keys.ts";

const range = { value: 300, min: 200, max: 500 };

describe("resizeKey", () => {
	test("arrows step 8px along the separator's axis", () => {
		expect(resizeKey("ArrowRight", false, "vertical", range)).toEqual({ kind: "set", value: 308 });
		expect(resizeKey("ArrowLeft", false, "vertical", range)).toEqual({ kind: "set", value: 292 });
		expect(resizeKey("ArrowDown", false, "horizontal", range)).toEqual({ kind: "set", value: 308 });
		expect(resizeKey("ArrowUp", false, "horizontal", range)).toEqual({ kind: "set", value: 292 });
	});

	test("the other axis does nothing", () => {
		expect(resizeKey("ArrowUp", false, "vertical", range)).toBeNull();
		expect(resizeKey("ArrowLeft", false, "horizontal", range)).toBeNull();
	});

	test("Shift takes the big step, and custom steps are used", () => {
		expect(resizeKey("ArrowRight", true, "vertical", range)).toEqual({ kind: "set", value: 340 });
		expect(resizeKey("ArrowRight", false, "vertical", { ...range, step: 1 })).toEqual({ kind: "set", value: 301 });
	});

	test("Home and End go to min and max, clamped steps stop at the ends", () => {
		expect(resizeKey("Home", false, "vertical", range)).toEqual({ kind: "set", value: 200 });
		expect(resizeKey("End", false, "vertical", range)).toEqual({ kind: "set", value: 500 });
		expect(resizeKey("ArrowRight", true, "vertical", { ...range, value: 490 })).toEqual({ kind: "set", value: 500 });
		expect(resizeKey("ArrowRight", false, "vertical", { ...range, value: 500 })).toBeNull();
	});

	test("Enter resets", () => {
		expect(resizeKey("Enter", false, "vertical", range)).toEqual({ kind: "reset" });
	});
});

describe("cyclePane", () => {
	test("F6 wraps forward and Shift+F6 backward", () => {
		expect(cyclePane("F6", false, 0, 3)).toBe(1);
		expect(cyclePane("F6", false, 2, 3)).toBe(0);
		expect(cyclePane("F6", true, 0, 3)).toBe(2);
		expect(cyclePane("F6", false, -1, 3)).toBe(0);
		expect(cyclePane("Tab", false, 0, 3)).toBe(-1);
	});
});

describe("splitSizes", () => {
	test("keeps both panes above their min", () => {
		expect(splitSizes(250, 1000)).toEqual([0.25, 0.75]);
		expect(splitSizes(50, 1000, [120, 120])).toEqual([0.12, 0.88]);
		expect(splitSizes(990, 1000, [120, 120])).toEqual([0.88, 0.12]);
	});
});
