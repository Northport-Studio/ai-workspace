/**
 * The Pane retirement ledger (F plan §4.4): every `.svelte` file under packages/shared/ui and apps/web/src that still
 * uses pre-Pane styling is listed in scripts/pane-baseline.txt, with the step or sub-plan that clears it. A file is
 * pre-Pane when it
 *   - uses the old Tailwind theme names (`bg-surface`, `text-fg-muted`, `rounded-control`, `rounded-panel`,
 *     `text-body`, `text-small`, `*-gray-1..12`, `*-brand-*`),
 *   - sets a text size in raw px (`text-[13px]`, `font-size: 13px`),
 *   - or names an icon that is not in Pane's sprite (`<Icon name="close">`: a Yard name ICON_MAP still translates).
 * The list may only shrink: a file that is pre-Pane and not listed fails, a line whose file is clean (or gone) fails
 * until it is taken out, and a line the committed list did not have fails. F54 empties and deletes the list.
 *
 *   bun run check:pane              check
 *   bun run check:pane --shrink     take out the lines nothing needs any more
 *   bun run check:pane --baseline   once: write today's files, each with the step that owns it
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, type SourceFile, sourceFiles } from "./lib/walk.ts";

export const BASELINE = "scripts/pane-baseline.txt";
const baselinePath = join(ROOT, BASELINE);

/** Pane's icon ids (the sprite's symbols). */
const ICONS = new Set<string>((JSON.parse(readFileSync(join(ROOT, "packages/pane/assets/icons/names.json"), "utf8")) as { names: string[] }).names);

export type Reason = "old-theme" | "px-text" | "yard-icon";

const V = "(?:[\\w-]+(?:\\[[^\\]]*\\])?:)*";
const OLD_THEME = new RegExp(
	`(?<![\\w-])${V}(?:bg-surface|text-fg-muted|rounded-control|rounded-panel|text-body|text-small|[a-z]+(?:-[a-z]+)?-gray-(?:1[0-2]|[1-9])|[a-z]+(?:-[a-z]+)?-brand-[a-z]+)(?![\\w-])`,
);
const PX_TEXT = /(?<![\w-])text-\[[0-9.]+px\]|font-size:\s*[0-9.]+px/;
/** A literal icon name on the icon components (`<Icon name="…">`, `<IconButton icon="…">`, any `icon="…"` prop). */
const ICON_ATTR = /<(?:Icon|IconButton)\b[^>]*?\b(?:name|icon)="([a-z0-9-]+)"|\bicon="([a-z0-9-]+)"/g;

/** Why this file is pre-Pane; empty when it is not. */
export function reasons(text: string): Reason[] {
	const out: Reason[] = [];
	if (OLD_THEME.test(text)) out.push("old-theme");
	if (PX_TEXT.test(text)) out.push("px-text");
	for (const m of text.matchAll(ICON_ATTR)) {
		const name = m[1] ?? m[2]!;
		if (!ICONS.has(name)) {
			out.push("yard-icon");
			break;
		}
	}
	return out;
}

/** The step of the F plan (§5.5) or the sub-plan that clears a file. */
export function owner(rel: string): string {
	if (!rel.startsWith("packages/shared/ui/")) return "F35";
	const parts = rel.slice("packages/shared/ui/".length).split("/");
	const name = parts.pop()!;
	const [dir, sub] = parts;
	if (!dir) return "F35";
	if (dir === "actions" || dir === "controls") return "F30";
	if (dir === "draft" || dir === "files" || dir === "resource" || dir === "status") return "F31";
	if (dir === "settings") return "F32";
	if (dir === "container") return "F33 W(items-detail)";
	if (dir === "canvas" || dir === "monitors" || dir === "view") return "F34";
	if (dir === "app") {
		if (sub === "sidebar") return "F33";
		if (/(Dialog|Form|Picker)/.test(name)) return "F32";
		if (/(Row|List|Card|Item|Chip)\.svelte$/.test(name)) return "F31";
		return "F33";
	}
	return "F35";
}

export interface Entry {
	file: string;
	owner: string;
}

/** The ledger's lines: `<file>  <owner>  <reasons>`; `#` starts a comment. */
export function parse(text: string): Entry[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("#"))
		.map((line) => {
			const [file, ...rest] = line.split(/\s{2,}|\t/);
			return { file: file!, owner: rest[0] ?? "" };
		});
}

/** Each pre-Pane `.svelte` file, with why. */
export function scan(files: SourceFile[]): Map<string, Reason[]> {
	const out = new Map<string, Reason[]>();
	for (const { rel, text } of files) {
		if (!rel.endsWith(".svelte")) continue;
		const why = reasons(text);
		if (why.length) out.set(rel, why);
	}
	return out;
}

/** What is wrong between the ledger and today's files. `before` is the committed ledger, when there is one. */
export function compare(ledger: Entry[], now: Map<string, Reason[]>, before: Entry[] | null = null): string[] {
	const listed = new Set(ledger.map((e) => e.file));
	const problems: string[] = [];
	for (const [file, why] of [...now].sort(([a], [b]) => a.localeCompare(b))) {
		if (!listed.has(file)) problems.push(`${file} uses pre-Pane styling (${why.join(", ")}) and is not in ${BASELINE}: use Pane's classes and tokens`);
	}
	for (const { file } of ledger) if (!now.has(file)) problems.push(`${BASELINE}: ${file} is clean (or gone), so take it out (bun run check:pane --shrink)`);
	if (before) {
		const had = new Set(before.map((e) => e.file));
		for (const { file } of ledger) if (!had.has(file)) problems.push(`${BASELINE}: ${file} was added, and this list may only shrink`);
	}
	return problems;
}

const HEADER = [
	"# Pre-Pane files (scripts/check-pane.ts, F plan section 4.4). This list may only shrink; F54 empties and deletes it.",
	"# <file>  <the step or sub-plan that clears it>  <why: old-theme, px-text, yard-icon>",
	"",
].join("\n");

export function format(entries: { file: string; owner: string; why: Reason[] }[]): string {
	const width = Math.max(0, ...entries.map((e) => e.file.length));
	return `${HEADER}${entries
		.sort((a, b) => a.file.localeCompare(b.file))
		.map((e) => `${e.file.padEnd(width)}  ${e.owner}  ${e.why.join(",")}`)
		.join("\n")}\n`;
}

function committed(): Entry[] | null {
	try {
		return parse(execFileSync("git", ["show", `HEAD:${BASELINE}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
	} catch {
		return null;
	}
}

export function checkPane(files: SourceFile[], argv: string[] = []): string[] {
	const now = scan(files);
	if (argv.includes("--baseline")) {
		writeFileSync(baselinePath, format([...now].map(([file, why]) => ({ file, owner: owner(file), why }))));
		console.log(`pane baseline: ${now.size} files`);
		return [];
	}
	const ledger = existsSync(baselinePath) ? parse(readFileSync(baselinePath, "utf8")) : [];
	if (argv.includes("--shrink")) {
		const kept = ledger.filter((e) => now.has(e.file));
		writeFileSync(baselinePath, format(kept.map((e) => ({ file: e.file, owner: e.owner, why: now.get(e.file)! }))));
		console.log(`pane baseline: ${ledger.length} -> ${kept.length}`);
		return [];
	}
	const problems = compare(ledger, now, committed());
	if (problems.length) console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	else console.log(`pane ok: ${ledger.length} pre-Pane files left in the ledger`);
	return problems;
}

if (import.meta.main && checkPane(sourceFiles(), process.argv).length) process.exit(1);
