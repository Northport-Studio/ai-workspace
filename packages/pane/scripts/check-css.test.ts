import { describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkCss, checkFiles } from "./check-css.ts";

const kinds = (css: string) => checkCss(css, "x.css").map((f) => f.kind);

describe("checkCss", () => {
	test("flags hex, rgb and hsl colour literals", () => {
		expect(kinds(".a { color: #fff; }")).toEqual(["colour"]);
		expect(kinds(".a { background: rgba(0,0,0,.2); }")).toEqual(["colour"]);
		expect(kinds(".a { background: hsl(10 20% 30%); }")).toEqual(["colour"]);
		expect(kinds(".a { box-shadow: 0 0 0 1px #12345678; }")).toEqual(["colour"]);
	});

	test("passes token colours and ids that look like hex", () => {
		expect(kinds(".a { color: var(--text); background: color-mix(in srgb, var(--white) 8%, transparent); }")).toEqual([]);
		expect(kinds("#fade-in { color: var(--text); }")).toEqual([]);
		expect(kinds(".a { content: '#fff'; }").length).toBeLessThanOrEqual(1);
	});

	test("ignores comments and keeps line numbers", () => {
		const found = checkCss("/* #fff\n rgba(0,0,0,1) */\n.a {\n  color: #000;\n}", "x.css");
		expect(found).toHaveLength(1);
		expect(found[0]!.line).toBe(4);
	});

	test("radius must be a token, 0, 50% or a pill", () => {
		expect(kinds(".a { border-radius: 8px; }")).toEqual(["radius"]);
		expect(kinds(".a { border-top-left-radius: 6px; }")).toEqual(["radius"]);
		expect(kinds(".a { border-radius: var(--r-3) var(--r-3) 0 0; }")).toEqual([]);
		expect(kinds(".a { border-radius: 50%; }")).toEqual([]);
		expect(kinds(".a { border-radius: var(--r-2) !important; }")).toEqual([]);
		expect(kinds(".a { border-radius: var(--r-4); }")).toEqual(["radius"]);
	});

	test("allowColour skips colour checks (token file)", () => {
		expect(checkCss(":root { --x: #fff; }", "tokens.css", { allowColour: true })).toEqual([]);
	});
});

describe("package css", () => {
	test("web/**/*.css has no colour literals or off-scale radii", () => {
		const root = join(import.meta.dir, "..", "web");
		const files: string[] = [];
		const walk = (d: string) => {
			for (const n of readdirSync(d)) {
				const p = join(d, n);
				if (statSync(p).isDirectory()) walk(p);
				else if (p.endsWith(".css")) files.push(p);
			}
		};
		walk(root);
		const found = checkFiles(files);
		expect(found.map((f) => `${f.file}:${f.line}: ${f.kind}: ${f.text}`)).toEqual([]);
	});
});
