/**
 * No pre-Pane styling (F plan §4.4, closed by F54): every `.svelte` file under packages/shared/ui and apps/web/src
 * uses Pane's classes, tokens and icons. A file fails when it
 *   - uses the old Tailwind theme names (`bg-surface`, `text-fg-muted`, `rounded-control`, `rounded-panel`,
 *     `text-body`, `text-small`, `*-gray-1..12`, `*-brand-*`),
 *   - sets a text size in raw px (`text-[13px]`, `font-size: 13px`),
 *   - or names an icon that is not in Pane's sprite (`<Icon name="close">`: a Yard name ICON_MAP still translates).
 * There is no ledger any more: any match fails.
 *
 *   bun run check:pane
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, type SourceFile, sourceFiles } from "./lib/walk.ts";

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

/** One problem per pre-Pane file. */
export function problemsOf(now: Map<string, Reason[]>): string[] {
	return [...now].sort(([a], [b]) => a.localeCompare(b)).map(([file, why]) => `${file} uses pre-Pane styling (${why.join(", ")}): use Pane's classes, tokens and icons`);
}

export function checkPane(files: SourceFile[]): string[] {
	const problems = problemsOf(scan(files));
	if (problems.length) console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	else console.log("pane ok: no pre-Pane styling");
	return problems;
}

if (import.meta.main && checkPane(sourceFiles()).length) process.exit(1);
