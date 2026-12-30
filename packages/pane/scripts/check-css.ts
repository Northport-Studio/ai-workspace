#!/usr/bin/env bun
// Lint for Pane's CSS: colours come from tokens and corners from the radius scale.
// - A colour literal (hex, rgb(), rgba(), hsl(), hsla()) is allowed only in the generated web/css/tokens.css
//   and web/css/tokens-auto.css.
// - A border radius must be var(--r-0..3), 0, 50% or 999px (each part of a shorthand).
// Usage: bun run scripts/check-css.ts [--summary] [files...]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export type Finding = { file: string; line: number; kind: "colour" | "radius"; text: string };

const ROOT = join(import.meta.dir, "..");
const EXEMPT = new Set(["web/css/tokens.css", "web/css/tokens-auto.css"]);
const COLOUR = /#[0-9a-fA-F]{3,8}(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?)\(/;
const RADIUS_PROP = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/;
const RADIUS_OK = /^(?:var\(--r-[0-3]\)|0|0px|50%|999px|inherit|initial|unset)$/;

function stripComments(css: string): string {
	// Keep newlines so line numbers stay right.
	return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

function radiusOk(value: string): boolean {
	const v = value.replace(/!important/g, "").trim();
	const parts: string[] = [];
	let depth = 0;
	let cur = "";
	for (const ch of v) {
		if (ch === "(") depth++;
		if (ch === ")") depth--;
		if (depth === 0 && (ch === " " || ch === "/" || ch === "\t" || ch === "\n")) {
			if (cur) parts.push(cur);
			cur = "";
		} else cur += ch;
	}
	if (cur) parts.push(cur);
	return parts.length > 0 && parts.every((p) => RADIUS_OK.test(p));
}

/** Checks one stylesheet. `file` is only used in the findings. */
export function checkCss(source: string, file: string, opts: { allowColour?: boolean } = {}): Finding[] {
	const css = stripComments(source);
	const out: Finding[] = [];
	let buf = "";
	let bufStart = 0;
	let line = 1;
	let paren = 0;
	let quote: string | null = null;
	const flush = (isDecl: boolean) => {
		const text = buf.trim();
		if (isDecl && text) {
			const colon = text.indexOf(":");
			if (colon > 0 && !text.startsWith("@")) {
				const prop = text.slice(0, colon).trim().toLowerCase();
				const value = text.slice(colon + 1).trim();
				const lead = buf.slice(0, buf.length - buf.trimStart().length);
				const at = bufStart + (lead.match(/\n/g)?.length ?? 0);
				if (!opts.allowColour && COLOUR.test(value)) out.push({ file, line: at, kind: "colour", text });
				if (RADIUS_PROP.test(prop) && !radiusOk(value)) out.push({ file, line: at, kind: "radius", text });
			}
		}
		buf = "";
		bufStart = line;
	};
	for (const ch of css) {
		if (quote) {
			buf += ch;
			if (ch === quote) quote = null;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
			buf += ch;
		} else if (ch === "(") {
			paren++;
			buf += ch;
		} else if (ch === ")") {
			paren = Math.max(0, paren - 1);
			buf += ch;
		} else if (paren === 0 && ch === "{") flush(false);
		else if (paren === 0 && (ch === ";" || ch === "}")) flush(true);
		else buf += ch;
		if (ch === "\n") line++;
	}
	return out;
}

function walk(dir: string): string[] {
	const files: string[] = [];
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) files.push(...walk(p));
		else if (name.endsWith(".css")) files.push(p);
	}
	return files;
}

export function checkFiles(files: string[]): Finding[] {
	const out: Finding[] = [];
	for (const abs of files) {
		const rel = relative(ROOT, abs);
		out.push(...checkCss(readFileSync(abs, "utf8"), rel, { allowColour: EXEMPT.has(rel) }));
	}
	return out;
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const summary = args.includes("--summary");
	const named = args.filter((a) => !a.startsWith("--"));
	const files = named.length ? named.map((f) => join(process.cwd(), f)) : walk(join(ROOT, "web")).sort();
	const findings = checkFiles(files);
	if (!summary) for (const f of findings) console.log(`${f.file}:${f.line}: ${f.kind}: ${f.text.slice(0, 160)}`);
	const colours = findings.filter((f) => f.kind === "colour").length;
	const radii = findings.filter((f) => f.kind === "radius").length;
	console.log(`check:css: ${colours} colour, ${radii} radius findings in ${files.length} files`);
	process.exit(findings.length ? 1 : 0);
}
