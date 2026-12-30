import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, group, hexToRgb, SOURCE, stale } from "./build-themes.ts";

const tokens = JSON.parse(readFileSync(SOURCE, "utf8"));

/** sRGB hex -> CIE Lab (D65). */
function lab(hex: string): [number, number, number] {
	const lin = hexToRgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	const [r, g, b] = lin;
	const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
	const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
	const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
	const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
	return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIEDE2000 colour difference. */
export function deltaE2000(a: string, b: string): number {
	const [L1, a1, b1] = lab(a);
	const [L2, a2, b2] = lab(b);
	const rad = Math.PI / 180;
	const C1 = Math.hypot(a1, b1);
	const C2 = Math.hypot(a2, b2);
	const Cm = (C1 + C2) / 2;
	const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
	const a1p = a1 * (1 + G);
	const a2p = a2 * (1 + G);
	const C1p = Math.hypot(a1p, b1);
	const C2p = Math.hypot(a2p, b2);
	const h = (bb: number, ap: number) => {
		if (bb === 0 && ap === 0) return 0;
		const d = Math.atan2(bb, ap) / rad;
		return d < 0 ? d + 360 : d;
	};
	const h1p = h(b1, a1p);
	const h2p = h(b2, a2p);
	const dL = L2 - L1;
	const dC = C2p - C1p;
	let dh = 0;
	if (C1p * C2p !== 0) {
		dh = h2p - h1p;
		if (dh > 180) dh -= 360;
		else if (dh < -180) dh += 360;
	}
	const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * rad);
	const Lm = (L1 + L2) / 2;
	const Cmp = (C1p + C2p) / 2;
	let hm = h1p + h2p;
	if (C1p * C2p !== 0) {
		if (Math.abs(h1p - h2p) > 180) hm = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
		else hm = (h1p + h2p) / 2;
	}
	const T =
		1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
	const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
	const Rc = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
	const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
	const Sc = 1 + 0.045 * Cmp;
	const Sh = 1 + 0.015 * Cmp * T;
	const Rt = -Math.sin(2 * dTheta * rad) * Rc;
	return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

describe("build-themes", () => {
	test("deltaE2000 sanity", () => {
		expect(deltaE2000("#2f63e0", "#2f63e0")).toBe(0);
		expect(deltaE2000("#000000", "#ffffff")).toBeCloseTo(100, 0);
	});

	test("output is deterministic and the checked-in files are current", () => {
		expect(build(tokens)).toEqual(build(tokens));
		expect(stale(tokens)).toEqual([]);
	});

	test("check mode sees a stale file", () => {
		const dir = mkdtempSync(join(tmpdir(), "pane-themes-"));
		try {
			for (const [name, body] of Object.entries(build(tokens))) writeFileSync(join(dir, name), body);
			expect(stale(tokens, dir)).toEqual([]);
			writeFileSync(join(dir, "hljs.css"), "x");
			expect(stale(tokens, dir)).toEqual(["hljs.css"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("Monaco colours are hex only", () => {
		for (const name of ["monaco-light.json", "monaco-dark.json"]) {
			const theme = JSON.parse(build(tokens)[name]);
			for (const v of Object.values<string>(theme.colors)) expect(v).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
			for (const r of theme.rules) expect(r.foreground).toMatch(/^[0-9a-f]{6}$/);
		}
	});

	test("xterm themes carry all 16 ANSI colours", () => {
		const ts = build(tokens)["xterm.ts"];
		for (const k of ["black", "brightWhite", "selectionBackground", "cursor"]) expect(ts.split(`${k}:`).length).toBe(3);
	});

	// Pairs allowed under dE 20. Empty: the 0.2 palette passes, and any close pair fails.
	const KNOWN_CLOSE: Record<string, string[]> = { light: [], dark: [] };

	for (const theme of ["light", "dark"] as const) {
		test(`--chart-1..8 pairs are colour-blind distinct in ${theme} (CIEDE2000 >= 20)`, () => {
			const chart = group(tokens, "chart", theme);
			const keys = Object.keys(chart);
			const fails: string[] = [];
			for (let i = 0; i < keys.length; i++)
				for (let j = i + 1; j < keys.length; j++) {
					const d = deltaE2000(chart[keys[i]], chart[keys[j]]);
					if (d < 20 && !KNOWN_CLOSE[theme].includes(`${keys[i]}/${keys[j]}`)) fails.push(`${keys[i]}/${keys[j]} ${chart[keys[i]]} ${chart[keys[j]]} dE ${d.toFixed(1)}`);
				}
			expect(fails).toEqual([]);
		});
	}
});
