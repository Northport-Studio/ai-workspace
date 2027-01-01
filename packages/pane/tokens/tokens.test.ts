import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildCss, buildTs, CSS_OUT, readTokens, THEMED, TS_OUT } from "../scripts/build-tokens.ts";
import { dark, light } from "../web/tokens.ts";

const t = readTokens() as Record<string, any>;

describe("token sync", () => {
	test("web/css/tokens.css is generated from tokens.json", () => {
		expect(readFileSync(CSS_OUT, "utf8")).toBe(buildCss(t));
	});
	test("web/tokens.ts is generated from tokens.json", () => {
		expect(readFileSync(TS_OUT, "utf8")).toBe(buildTs(t));
	});
	test("hue (legacy) equals label.light 1..8", () => {
		for (const [k, v] of Object.entries(t.hue)) expect(t.label.light[k]).toBe(v);
	});
});

describe("dark theme", () => {
	test("every themed group has the same keys in light and dark", () => {
		for (const group of Object.keys(THEMED)) {
			expect(Object.keys(t[group].dark).sort()).toEqual(Object.keys(t[group].light).sort());
		}
	});
	test("generated dark map covers every light token", () => {
		for (const k of Object.keys(light)) expect(k in dark).toBe(true);
	});
});

function lum(hex: string): number {
	const h = hex.replace("#", "");
	const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
	const ch = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
	const lin = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}
export function contrast(a: string, b: string): number {
	const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
	return (x! + 0.05) / (y! + 0.05);
}

describe("contrast (WCAG AA 4.5:1)", () => {
	const fg = ["text", "text2", "text3", "accentText", "dangerText", "warningText", "successText", "infoText"];
	const bg = ["bg", "panel", "raised"];
	for (const theme of ["light", "dark"] as const) {
		for (const f of fg) {
			for (const b of bg) {
				test(`${theme} ${f} on ${b}`, () => {
					const c = t.color[theme];
					expect(contrast(c[f], c[b])).toBeGreaterThanOrEqual(4.5);
				});
			}
		}
	}
});
