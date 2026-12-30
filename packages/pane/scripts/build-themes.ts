#!/usr/bin/env bun
// Generates the editor and terminal themes from tokens/tokens.json:
//   web/themes/monaco-light.json, web/themes/monaco-dark.json  (Monaco IStandaloneThemeData)
//   web/themes/hljs.css                                       (highlight.js classes on var(--syn-*))
//   web/themes/xterm.ts                                       (xterm.js ITheme, light and dark)
// Usage: bun run scripts/build-themes.ts [--check]   (--check fails when a generated file is stale)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
export const SOURCE = join(ROOT, "tokens/tokens.json");
export const OUT_DIR = join(ROOT, "web/themes");

type Json = Record<string, any>;
type Theme = "light" | "dark";
type Map = Record<string, string>;

/** One themed group with the dark map laid over the light one (dark may list only what differs). */
export function group(t: Json, name: string, theme: Theme): Map {
	const g = t[name];
	return theme === "light" ? { ...g.light } : { ...g.light, ...g.dark };
}

export function hexToRgb(hex: string): [number, number, number] {
	let h = hex.replace("#", "");
	if (h.length === 3) h = [...h].map((c) => c + c).join("");
	if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) throw new Error(`not a hex colour: ${hex}`);
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

/** `a` mixed into `b`: `p` is the share of `a` (0..1), as `color-mix(in srgb, a p, b)`. */
export function mix(a: string, b: string, p: number): string {
	const x = hexToRgb(a);
	const y = hexToRgb(b);
	return `#${x.map((v, i) => hex2(v * p + y[i] * (1 - p))).join("")}`;
}

/** `#rrggbb` plus an alpha byte. */
const alpha = (hex: string, a: number) => `${hex.slice(0, 7)}${hex2(a * 255)}`;
const bare = (hex: string) => hex.replace("#", "").toLowerCase();

export function monaco(t: Json, theme: Theme) {
	const c = group(t, "color", theme);
	const s = group(t, "syntax", theme);
	const g = group(t, "gitMark", theme);
	const rule = (token: string, key: string, fontStyle?: string) => ({ token, foreground: bare(s[key]), ...(fontStyle ? { fontStyle } : {}) });
	return {
		base: theme === "light" ? "vs" : "vs-dark",
		inherit: true,
		rules: [
			rule("", "var"),
			rule("comment", "com", "italic"),
			rule("keyword", "kw"),
			rule("storage", "kw"),
			rule("string", "str"),
			rule("string.escape", "num"),
			rule("regexp", "str"),
			rule("number", "num"),
			rule("constant", "num"),
			rule("type", "type"),
			rule("type.identifier", "type"),
			rule("class", "type"),
			rule("function", "fn"),
			rule("entity.name.function", "fn"),
			rule("variable", "var"),
			rule("variable.predefined", "type"),
			rule("identifier", "var"),
			rule("attribute.name", "prop"),
			rule("property", "prop"),
			rule("tag", "kw"),
			rule("attribute.value", "str"),
			rule("operator", "op"),
			rule("delimiter", "punc"),
			rule("delimiter.bracket", "punc"),
		],
		colors: {
			"editor.background": c.bg,
			"editor.foreground": c.text,
			"editorLineNumber.foreground": c.text3,
			"editorLineNumber.activeForeground": c.text,
			"editorCursor.foreground": c.accent,
			"editor.selectionBackground": c.selectSoft,
			"editor.inactiveSelectionBackground": mix(c.selectSoft, c.bg, 0.6),
			"editor.lineHighlightBackground": mix(c.text, c.bg, 0.04),
			"editor.lineHighlightBorder": mix(c.text, c.bg, 0.04),
			"editor.findMatchBackground": alpha(c.warning, 0.35),
			"editor.findMatchHighlightBackground": alpha(c.warning, 0.2),
			"editorIndentGuide.background1": c.line,
			"editorIndentGuide.activeBackground1": c.lineStrong,
			"editorWhitespace.foreground": c.line,
			"editorBracketMatch.border": c.lineStrong,
			"editorBracketMatch.background": mix(c.accent, c.bg, 0.12),
			"editorGutter.background": c.bg,
			"editorGutter.addedBackground": g.add,
			"editorGutter.modifiedBackground": g.mod,
			"editorGutter.deletedBackground": g.del,
			"diffEditor.insertedTextBackground": alpha(g.add, 0.2),
			"diffEditor.removedTextBackground": alpha(g.del, 0.2),
			"editorError.foreground": c.danger,
			"editorWarning.foreground": c.warning,
			"editorInfo.foreground": c.info,
			"editorWidget.background": c.raised,
			"editorWidget.border": c.line,
			"editorSuggestWidget.background": c.raised,
			"editorSuggestWidget.border": c.line,
			"editorSuggestWidget.selectedBackground": c.selectSoft,
			"editorHoverWidget.background": c.raised,
			"editorHoverWidget.border": c.line,
			"scrollbarSlider.background": alpha(c.text3, 0.25),
			"scrollbarSlider.hoverBackground": alpha(c.text3, 0.4),
			"scrollbarSlider.activeBackground": alpha(c.text3, 0.55),
			"minimap.background": c.bg,
			focusBorder: c.accent,
		},
	};
}

/** highlight.js classes -> syntax token key. The CSS reads var(--syn-*), so one file follows every theme. */
const HLJS: [string, string][] = [
	[".hljs-comment, .hljs-quote", "com"],
	[".hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-built_in.hljs-keyword, .hljs-doctag, .hljs-meta .hljs-keyword", "kw"],
	[".hljs-string, .hljs-regexp, .hljs-addition, .hljs-meta .hljs-string, .hljs-template-tag", "str"],
	[".hljs-number, .hljs-symbol, .hljs-bullet, .hljs-link", "num"],
	[".hljs-title, .hljs-title.function_, .hljs-section", "fn"],
	[".hljs-type, .hljs-title.class_, .hljs-built_in, .hljs-class .hljs-title", "type"],
	[".hljs-attr, .hljs-attribute, .hljs-property, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id", "prop"],
	[".hljs-operator, .hljs-selector-pseudo", "op"],
	[".hljs-variable, .hljs-template-variable, .hljs-params, .hljs-subst", "var"],
	[".hljs-punctuation, .hljs-tag", "punc"],
	[".hljs-meta", "com"],
];

export function hljsCss(t: Json): string {
	const keys = Object.keys(t.syntax.light);
	for (const [, k] of HLJS) if (!keys.includes(k)) throw new Error(`syntax token ${k} missing from tokens.json`);
	const out = [
		"/* Generated by scripts/build-themes.ts from tokens/tokens.json. Do not edit.",
		"   highlight.js on the Pane syntax tokens (--syn-*): follows data-theme and .p-dark with no second file. */",
		".hljs { color: var(--syn-var); background: transparent; }",
		...HLJS.map(([sel, k]) => `${sel} { color: var(--syn-${k}); }`),
		".hljs-comment, .hljs-quote { font-style: italic; }",
		".hljs-deletion { color: var(--danger-text); background: var(--danger-soft); }",
		".hljs-addition { background: var(--success-soft); }",
		".hljs-emphasis { font-style: italic; }",
		".hljs-strong { font-weight: 600; }",
		"",
	];
	return out.join("\n");
}

const ANSI_NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

export function xterm(t: Json, theme: Theme): Map {
	const term = group(t, "term", theme);
	const ansi = group(t, "ansi", theme);
	const out: Map = {
		background: term.bg,
		foreground: term.fg,
		cursor: term.cursor,
		cursorAccent: term.bg,
		selectionBackground: term.selection,
	};
	ANSI_NAMES.forEach((n, i) => {
		out[n] = ansi[String(i)];
	});
	ANSI_NAMES.forEach((n, i) => {
		out[`bright${n[0].toUpperCase()}${n.slice(1)}`] = ansi[String(i + 8)];
	});
	return out;
}

export function xtermTs(t: Json): string {
	const obj = (m: Map) => `{\n${Object.entries(m).map(([k, v]) => `\t${k}: "${v}",`).join("\n")}\n}`;
	return [
		"// Generated by scripts/build-themes.ts from tokens/tokens.json. Do not edit.",
		"// xterm.js ITheme objects from the term and ansi tokens: `new Terminal({ theme: xtermDark })`.",
		"export type XtermTheme = Record<string, string>;",
		`export const xtermLight: XtermTheme = ${obj(xterm(t, "light"))};`,
		`export const xtermDark: XtermTheme = ${obj(xterm(t, "dark"))};`,
		"",
	].join("\n");
}

/** Every generated file: path relative to web/themes -> contents. */
export function build(t: Json): Record<string, string> {
	const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
	return {
		"monaco-light.json": json(monaco(t, "light")),
		"monaco-dark.json": json(monaco(t, "dark")),
		"hljs.css": hljsCss(t),
		"xterm.ts": xtermTs(t),
	};
}

export function stale(t: Json, dir = OUT_DIR): string[] {
	return Object.entries(build(t))
		.filter(([name, body]) => !existsSync(join(dir, name)) || readFileSync(join(dir, name), "utf8") !== body)
		.map(([name]) => name);
}

if (import.meta.main) {
	const t = JSON.parse(readFileSync(SOURCE, "utf8"));
	if (process.argv.includes("--check")) {
		const bad = stale(t);
		if (bad.length) {
			console.error(`build-themes: stale ${bad.join(", ")}; run \`bun run scripts/build-themes.ts\``);
			process.exit(1);
		}
		console.log("build-themes: up to date");
	} else {
		mkdirSync(OUT_DIR, { recursive: true });
		for (const [name, body] of Object.entries(build(t))) writeFileSync(join(OUT_DIR, name), body);
		console.log(`build-themes: wrote ${Object.keys(build(t)).length} files to web/themes`);
	}
}
