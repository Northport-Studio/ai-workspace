// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { applyPlaygroundMessage, EMPTY_PLAYGROUND, fromFrame, LOG_TEXT_MAX, MAX_LOGS, MAX_MEASURES, MESSAGE_MAX_BYTES, measureText, readPlaygroundMessage } from "./playground.ts";

describe("readPlaygroundMessage", () => {
	test("the two messages", () => {
		expect(readPlaygroundMessage({ type: "yard:measure", name: " fps ", value: 60, unit: "fps" })).toEqual({ type: "yard:measure", name: "fps", value: 60, unit: "fps" });
		expect(readPlaygroundMessage({ type: "yard:measure", name: "state", value: "stable" })).toEqual({ type: "yard:measure", name: "state", value: "stable" });
		expect(readPlaygroundMessage({ type: "yard:log", text: "step 4" })).toEqual({ type: "yard:log", text: "step 4" });
	});
	test("turns away the wrong shape", () => {
		for (const bad of [null, "yard:log", [1], {}, { type: "yard:other" }, { type: "yard:measure", name: "x" }, { type: "yard:measure", name: "", value: 1 }, { type: "yard:measure", name: "x", value: Number.NaN }, { type: "yard:measure", name: "x", value: Infinity }, { type: "yard:measure", name: "x", value: {} }, { type: "yard:measure", name: "x", value: 1, unit: 3 }, { type: "yard:log", text: 4 }, { type: "yard:log", text: "  " }]) {
			expect(readPlaygroundMessage(bad)).toBeNull();
		}
	});
	test("size limits", () => {
		expect(readPlaygroundMessage({ type: "yard:measure", name: "n".repeat(61), value: 1 })).toBeNull();
		expect(readPlaygroundMessage({ type: "yard:measure", name: "n", value: 1, unit: "u".repeat(17) })).toBeNull();
		expect(readPlaygroundMessage({ type: "yard:log", text: "t".repeat(LOG_TEXT_MAX + 1) })).toBeNull();
		expect(readPlaygroundMessage({ type: "yard:log", text: "t", pad: "p".repeat(MESSAGE_MAX_BYTES) })).toBeNull();
		const cyclic: Record<string, unknown> = { type: "yard:log", text: "x" };
		cyclic.self = cyclic;
		expect(readPlaygroundMessage(cyclic)).toBeNull();
	});
	test("control characters are removed", () => {
		expect(readPlaygroundMessage({ type: "yard:log", text: "a\u0000b\u001b[0m\nc" })).toEqual({ type: "yard:log", text: "ab[0m\nc" });
	});
});

describe("fromFrame", () => {
	test("only the frame's own window, in the opaque sandbox origin", () => {
		const frame = {};
		expect(fromFrame({ source: frame, origin: "null" }, frame)).toBe(true);
		expect(fromFrame({ source: {}, origin: "null" }, frame)).toBe(false);
		expect(fromFrame({ source: frame, origin: "https://evil.example" }, frame)).toBe(false);
		expect(fromFrame({ source: null, origin: "null" }, null)).toBe(false);
	});
});

describe("applyPlaygroundMessage", () => {
	test("figures replace by name and side; logs keep the last lines", () => {
		let s = applyPlaygroundMessage(EMPTY_PLAYGROUND, { type: "yard:measure", name: "fps", value: 30 }, "a");
		s = applyPlaygroundMessage(s, { type: "yard:measure", name: "fps", value: 60 }, "a");
		s = applyPlaygroundMessage(s, { type: "yard:measure", name: "fps", value: 40 }, "b");
		expect(s.measures).toEqual([{ name: "fps", value: 60, variant: "a" }, { name: "fps", value: 40, variant: "b" }]);
		for (let i = 0; i < MAX_LOGS + 10; i++) s = applyPlaygroundMessage(s, { type: "yard:log", text: `line ${i}` });
		expect(s.logs.length).toBe(MAX_LOGS);
		expect(s.logs.at(-1)?.text).toBe(`line ${MAX_LOGS + 9}`);
	});
	test("bad yard: messages count as dropped, others are ignored", () => {
		let s = applyPlaygroundMessage(EMPTY_PLAYGROUND, { type: "yard:measure", name: "x" });
		expect(s.dropped).toBe(1);
		s = applyPlaygroundMessage(s, { hello: 1 });
		expect(s).toEqual({ ...EMPTY_PLAYGROUND, dropped: 1 });
	});
	test("at most MAX_MEASURES names", () => {
		let s = EMPTY_PLAYGROUND;
		for (let i = 0; i < MAX_MEASURES + 2; i++) s = applyPlaygroundMessage(s, { type: "yard:measure", name: `m${i}`, value: i });
		expect(s.measures.length).toBe(MAX_MEASURES);
		expect(s.dropped).toBe(2);
	});
	test("measureText", () => {
		expect(measureText({ value: 1200, unit: "ms" })).toBe("1,200 ms");
		expect(measureText({ value: 0.0041234 })).toBe("0.004123");
		expect(measureText({ value: "stable" })).toBe("stable");
	});
});
