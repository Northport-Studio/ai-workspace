/**
 * Design tokens only (docs/design/tokens.md).
 *
 *   bun run scripts/check-tokens.ts         fail on anything off the token set
 *   bun run scripts/check-tokens.ts --fix   rewrite what it can onto the tokens first
 *
 * Checked in apps/web/src and packages/shared/ui: arbitrary text sizes (`text-[13px]`), arbitrary radii
 * (`rounded-[8px]`), CSS radii that are not Pane's (`--r-*`, through `--radius-*`, or 50% / 999px), tracking, the
 * removed colour names (`text-fg-5`, `bg-hover-2`, violet, …), raw hex in components (Pane's own CSS lives in
 * @yard/pane, outside these folders), and CSS font sizes below 12px. Pane's 11px step (`text-tiny`, `--text-xs`)
 * is for counts, badges, keys and the status bar only (`TINY`). `--fix` maps sizes to Pane's step scale (13px is
 * `text-md`, 12px `text-sm`), radii to `rounded-control` / `rounded-panel`, and the old colour names to the
 * semantic aliases. tokens.css itself is the one place values live.
 */
import { writeFileSync } from "node:fs";
import { type SourceFile, sourceFiles } from "./lib/walk.ts";

/** Files that hold values by design: the tokens, and generated syntax themes built from them. */
const exempt = new Set(["packages/shared/ui/tokens.css"]);

// ---- Type scale ------------------------------------------------------------------------------

/** The files that may use Pane's 11px step: counts, badges, keys and the status bar. */
export const TINY = /(^|\/)(Count|Badge|Kbd|StatusBar)[\w-]*\.svelte$/;

/** A pixel size to its Pane step (tiny 11, sm 12, md 13, reading 15, h2 18, h1 24, display 32). Nothing goes below `sm` except where `tiny` is allowed. */
export function step(px: number, tiny = false): string {
	if (tiny && px <= 11.5) return "tiny";
	if (px <= 12.5) return "sm";
	if (px <= 14) return "md";
	if (px <= 16.5) return "reading";
	if (px <= 21) return "h2";
	if (px <= 28) return "h1";
	return "display";
}

/** Each step's Pane variable, for CSS: it follows the Comfortable scale with the classes. */
const SIZE_VAR: Record<string, string> = {
	tiny: "var(--text-xs)",
	sm: "var(--text-sm)",
	md: "var(--text-md)",
	reading: "var(--text-lg)",
	h3: "var(--text-lg)",
	h2: "var(--text-xl)",
	h1: "var(--text-2xl)",
	display: "var(--text-3xl)",
};

/** The largest px in a clamp() is what a wide screen sees; the step follows it. */
function sizeOf(expr: string): number | null {
	const px = [...expr.matchAll(/([0-9.]+)px/g)].map((m) => Number(m[1]));
	return px.length ? Math.max(...px) : null;
}

// ---- Colours ---------------------------------------------------------------------------------

type Role = "text" | "fill" | "line";

/** Old colour name → new alias, per role (text colour, background fill, border/ring/stroke). */
const COLORS: Record<string, Partial<Record<Role, string>> & { all?: string }> = {
	"bg-deep": { all: "bg" },
	bg: { all: "bg" },
	header: { all: "bg" },
	input: { all: "bg" },
	"surface-2": { all: "surface" },
	"surface-3": { all: "surface" },
	"surface-4": { all: "surface" },
	hover: { all: "surface-hover" },
	"hover-2": { all: "surface-hover" },
	"hover-3": { all: "surface-active" },
	"hover-4": { all: "surface-active" },
	off: { all: "line-strong" },
	"line-dim": { all: "line" },
	"line-faint": { all: "line" },
	"line-soft": { all: "line" },
	"line-2": { all: "line-strong" },
	"line-3": { all: "line-strong" },
	"line-check": { all: "line-strong" },
	"fg-2": { all: "fg" },
	"fg-3": { all: "fg-muted" },
	"fg-4": { all: "fg-muted" },
	"fg-5": { all: "fg-muted" },
	"fg-6": { all: "fg-muted" },
	"fg-7": { all: "fg-muted" },
	"fg-8": { all: "fg-muted" },
	"on-light": { text: "bg", fill: "fg", line: "fg" },
	accent: { text: "accent-text" },
	"accent-strong": { text: "accent-text", fill: "accent-hover", line: "accent" },
	"accent-link": { all: "accent-text" },
	"accent-link-hover": { all: "accent-hover" },
	green: { text: "ok-text", fill: "ok", line: "ok" },
	"green-tint": { text: "ok-text", fill: "ok-bg", line: "ok" },
	amber: { text: "warn-text", fill: "warn", line: "warn" },
	"amber-tint": { text: "warn-text", fill: "warn-bg", line: "warn" },
	"amber-solid": { text: "warn-text", fill: "warn", line: "warn" },
	star: { text: "warn-text", fill: "warn", line: "warn" },
	red: { text: "danger-text", fill: "danger", line: "danger" },
	"red-text": { text: "danger-text", fill: "danger", line: "danger" },
	"red-tint": { text: "danger-text", fill: "danger-bg", line: "danger" },
	"red-soft": { text: "danger-text", fill: "danger-bg", line: "danger" },
	"red-solid": { text: "danger-text", fill: "danger", line: "danger" },
	done: { text: "ok-text", fill: "ok-bg", line: "ok" },
	"done-fg": { all: "ok-text" },
	paper: { text: "bg", fill: "surface", line: "line" },
	"paper-white": { all: "surface" },
	"paper-fill": { all: "surface-hover" },
	"paper-panel": { all: "bg-subtle" },
	"paper-selected": { all: "accent-subtle" },
	"paper-line": { all: "line" },
	"paper-line-2": { all: "line" },
	"paper-line-3": { all: "line-strong" },
	"paper-check": { all: "line-strong" },
	"paper-green": { text: "ok-text", fill: "ok", line: "ok" },
	"paper-red": { text: "danger-text", fill: "danger", line: "danger" },
	"paper-amber": { text: "warn-text", fill: "warn", line: "warn" },
	"paper-disabled": { text: "fg-muted", fill: "surface-active", line: "line-strong" },
	"paper-accent": { text: "accent-text", fill: "accent", line: "accent" },
	ink: { all: "fg" },
	"ink-2": { all: "fg" },
	"ink-3": { all: "fg-muted" },
	"ink-4": { all: "fg-muted" },
	"ink-5": { all: "fg-muted" },
	"org-1": { all: "surface-active" },
	"org-2": { all: "surface-active" },
	"org-3": { all: "surface-active" },
	"org-4": { all: "surface-active" },
	"org-5": { all: "surface-active" },
	"avatar-1": { text: "fg" },
	"avatar-2": { text: "fg" },
	"avatar-3": { text: "fg" },
	"avatar-4": { text: "fg" },
	"avatar-5": { text: "fg" },
	"avatar-6": { text: "fg" },
	// F12: one focus ring (`focus-ring`, `--focus-ring`); what was coloured with the focus colour is the accent.
	focus: { all: "accent" },
};

const ROLE: Record<string, Role> = {
	text: "text",
	placeholder: "text",
	caret: "text",
	decoration: "line",
	bg: "fill",
	from: "fill",
	via: "fill",
	to: "fill",
	fill: "fill",
	accent: "fill",
	border: "line",
	"border-t": "line",
	"border-b": "line",
	"border-l": "line",
	"border-r": "line",
	"border-x": "line",
	"border-y": "line",
	ring: "line",
	"ring-offset": "line",
	outline: "line",
	stroke: "line",
	divide: "line",
};

/** Fills that were a translucent tint over dark: they become the solid soft background of their family. */
const SOFT: Record<string, string> = {
	accent: "accent-subtle",
	ok: "ok-bg",
	warn: "warn-bg",
	danger: "danger-bg",
	white: "surface-hover",
	fg: "surface-hover",
};

const names = Object.keys(COLORS)
	.concat(["accent", "white", "fg", "ok", "warn", "danger", "surface", "line", "line-strong"])
	.sort((a, b) => b.length - a.length)
	.map((n) => n.replace(/-/g, "\\-"));
const prefixes = Object.keys(ROLE)
	.sort((a, b) => b.length - a.length)
	.map((p) => p.replace(/-/g, "\\-"));
const colorRe = new RegExp(`(?<![\\w-])(${prefixes.join("|")})-(${names.join("|")})(?:/(\\[[^\\]]+\\]|[0-9.]+))?(?![\\w-])`, "g");

function mapColor(classAttr: string): (m: string, prefix: string, name: string, alpha?: string) => string {
	return (m, prefix, name, alpha) => {
		const role = ROLE[prefix]!;
		let to = name;
		const entry = COLORS[name];
		if (entry) to = entry[role] ?? entry.all ?? name;
		if (prefix === "text" && name === "white") to = /\bbg-(accent|red-solid|danger|accent-strong)\b/.test(classAttr) ? "accent-contrast" : "fg";
		if (alpha && role === "fill") {
			const soft = SOFT[to] ?? (to.endsWith("-bg") || to.startsWith("surface") || to === "bg" ? to : null);
			if (soft) return `${prefix}-${soft}`;
		}
		if (alpha && (role === "text" || role === "line")) alpha = undefined;
		if (alpha && name === "white") return `${prefix}-white/${alpha}`;
		const out = `${prefix}-${to}${alpha ? `/${alpha}` : ""}`;
		return out === m ? m : out;
	};
}

/** `var(--color-x)` in CSS and inline styles: the property says the role. */
function mapVar(line: string): string {
	return line.replace(/var\(--color-([a-z0-9-]+)\)/g, (m, name: string) => {
		const entry = COLORS[name];
		if (!entry) return m;
		const role: Role = /(^|[\s;{"'`])color\s*:/.test(line) && !/background|border|fill|stroke|outline|shadow/.test(line) ? "text" : /border|outline|stroke|shadow/.test(line) ? "line" : "fill";
		return `var(--color-${entry[role] ?? entry.all ?? name})`;
	});
}

// ---- Rewriting -------------------------------------------------------------------------------

const SHADOWS: Record<string, string> = {
	popover: "overlay",
	menu: "overlay",
	toolbar: "overlay",
	bar: "overlay",
	toast: "overlay",
	dialog: "overlay",
	lg: "overlay",
	"card-selected": "selected",
	card: "",
	block: "",
	sm: "",
	hero: "",
};

export function rewrite(src: string, isCss: boolean, tiny = false): string {
	let out = src;
	// Classes, wherever they are written (attributes, cx() calls, objects, multi-line templates).
	out = out.replace(/(?<![\w-])((?:[\w-]+(?:\[[^\]]*\])?:)*)text-\[(clamp\([^\]]+\)|[0-9.]+px)\]/g, (m, v: string, size: string) => {
		const px = sizeOf(size);
		return px == null ? m : `${v}text-${step(px, tiny)}`;
	});
	out = out.replace(/(?<![\w-])((?:[\w-]+(?:\[[^\]]*\])?:)*)rounded(-(?:t|b|l|r|tl|tr|bl|br|s|e|ss|se|es|ee))?-\[([^\]]+)\]/g, (_m, v: string, side = "", val: string) => {
		const px = Number.parseFloat(val);
		if (/%|999/.test(val) || px >= 99) return `${v}rounded${side}-full`;
		return `${v}rounded${side}-${px >= 8 ? "panel" : "control"}`;
	});
	out = out.replace(/(?<![\w-])((?:[\w-]+(?:\[[^\]]*\])?:)*)rounded(-(?:t|b|l|r|tl|tr|bl|br))?-(sm|md|lg|xl|2xl|3xl|xs)(?![\w\[-])/g, (_m, v: string, side = "", size?: string) =>
		size && ["lg", "xl", "2xl", "3xl"].includes(size) ? `${v}rounded${side}-panel` : `${v}rounded${side}-control`,
	);
	/** Drops a class and one of the spaces around it, so the list stays tidy. */
	const drop = (re: RegExp, keep: (...g: string[]) => string = () => "") => {
		out = out.replace(new RegExp(`( ?)(?<![\\w-])${re.source}(?![\\w-])( ?)`, "g"), (_m, before: string, ...rest) => {
			const after = rest[rest.length - 3] as string;
			const kept = keep(...(rest.slice(0, -3) as string[]));
			if (kept) return `${before}${kept}${after}`;
			return before && after ? " " : "";
		});
	};
	const V = "((?:[\\w-]+(?:\\[[^\\]]*\\])?:)*)";
	drop(new RegExp(`${V}tracking-(?:\\[[^\\]]+\\]|tight|tighter|wide|wider|widest|normal)`));
	drop(new RegExp(`${V}uppercase`));
	drop(new RegExp(`${V}leading-\\[([^\\]]+)\\]`), (v, val) => (!Number.isNaN(Number(val)) && Number(val) < 1.2 ? `${v}leading-none` : ""));
	drop(new RegExp(`${V}shadow-(popover|menu|toolbar|bar|toast|dialog|lg|card-selected|card|block|sm|hero)`), (v, sh) => (SHADOWS[sh!] ? `${v}shadow-${SHADOWS[sh!]}` : ""));
	// Colours per line, so `text-white` can look at the fill next to it.
	out = out
		.split("\n")
		.map((line) => line.replace(colorRe, mapColor(line)))
		.join("\n");
	// CSS: font sizes and radii in style blocks and stylesheets.
	out = out.replace(/font-size:\s*(clamp\([^;]+\)|[0-9.]+px)/g, (m, size: string) => {
		const px = sizeOf(size);
		return px == null ? m : `font-size: ${SIZE_VAR[step(px, tiny)]}`;
	});
	out = out.replace(/font:\s*(\d{3}\s+)?([0-9.]+)px\/([0-9.]+)/g, (_m, w = "", px: string) => {
		const s = step(Number(px), tiny);
		return `font: ${w}${SIZE_VAR[s]}/${s === "tiny" || s === "sm" || s === "md" ? "var(--lh)" : "var(--lh-tight)"}`;
	});
	// Pane's corners: 2px is a check, up to 3px a control, anything larger a panel (5px); round stays round.
	out = out.replace(/border-radius:\s*([0-9.]+)px(?=\s*[;"}\n])/g, (m, px: string) => {
		const n = Number(px);
		if (n === 0 || n >= 99) return m;
		return `border-radius: var(--radius-${n <= 2 ? "check" : n <= 3.5 ? "control" : "panel"})`;
	});
	out = out.split("\n").map(mapVar).join("\n");
	out = out.replace(/var\(--shadow-(popover|menu|toolbar|bar|toast|dialog)\)/g, "var(--shadow-overlay)");
	void isCss;
	return out;
}

// ---- Checking --------------------------------------------------------------------------------

const removed = Object.keys(COLORS).filter((n) => !n.startsWith("avatar-") && n !== "accent" && n !== "bg");
const removedRe = new RegExp(`(?<![\\w-])(?:${prefixes.join("|")})-(?:${removed.map((n) => n.replace(/-/g, "\\-")).join("|")})(?![\\w-])|--color-(?:${removed.map((n) => n.replace(/-/g, "\\-")).join("|")})\\b`);

const RULES: { re: RegExp; why: string; only?: RegExp; unless?: (match: string, rel: string) => boolean }[] = [
	{ re: /(?<![\w-])text-\[\d[^\]]*\]/, why: "arbitrary text size: use text-sm, text-md, text-reading, text-h3, text-h2, text-h1 or text-display (Pane's steps)" },
	{ re: /(?<![\w-])text-\[clamp/, why: "arbitrary text size: use a step of the type scale" },
	{ re: /(?<![\w-])rounded(-[a-z]+)?-\[/, why: "arbitrary radius: use rounded-control, rounded-panel or rounded-full" },
	{ re: /(?<![\w-])tracking-/, why: "letter spacing: the type scale uses normal tracking" },
	{ re: /(?<![\w-])uppercase(?![\w-])/, why: "all caps: write labels in sentence case" },
	{ re: /letter-spacing\s*:/, why: "letter spacing: the type scale uses normal tracking" },
	{ re: /font-size:\s*([0-9]|1[01](\.\d+)?)px|font-size:\s*0\.(?:[0-6]\d*|7(?:[0-4]\d*)?)rem/, why: "font size below 12px: use var(--text-sm) or larger", unless: (m, path) => TINY.test(path) && /\b11px/.test(m) },
	{ re: /(?<![\w-])text-tiny(?![\w-])|var\(--text-xs\)/, why: "the 11px step is for counts, badges, keys and the status bar: use text-sm", unless: (_m, path) => TINY.test(path) },
	{ re: /(?<![\w-])(?:[\w-]+(?:\[[^\]]*\])?:)*text-(?:small|body)(?![\w-])/, why: "removed at F54: use text-sm or text-md (Pane's steps)" },
	{ re: /(?<![\w-])(?:[\w-]+(?:\[[^\]]*\])?:)*[a-z]+(?:-[a-z]+)?-(?:gray-(?:1[0-2]|[1-9])|brand-[a-z]+)(?![\w-])|var\(--gray-\d+\)/, why: "removed at F54: use Pane's tokens (`bg-(--panel)`, `text-(--text-3)`, `var(--brand-*)`; docs/design/tokens.md)" },
	{ re: /border(?:-(?:top|bottom)-(?:left|right))?-radius:\s*[^;"}\n]*?(?<![\w-])(?!99+px)(?:[1-9]\d*(?:\.\d+)?|0?\.\d+)(?:px|rem|em)/, why: "radius off Pane's corners: use var(--radius-control), var(--radius-panel), var(--r-*), 50% or 999px", only: /\.svelte$|\.css$/ },
	{ re: /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/, why: "raw hex colour: use a token", only: /\.svelte$|\.css$/ },
	{ re: removedRe, why: "removed colour token: see docs/design/tokens.md" },
	{ re: /var\(--focus-color\)/, why: "removed: a keyboard focus ring is `focus-ring` (or outline: var(--focus-ring)); any other colour is var(--accent)" },
	{ re: /(?:linear|radial)-gradient\(/, why: "gradient: surfaces are flat" },
	{ re: /backdrop-(?:blur|filter)/, why: "blur: surfaces are flat" },
	{ re: /animate-pulse/, why: "pulse: running states use a still icon with text" },
	{ re: /\bsparkle|"✨"|✨/, why: "sparkle: say what the action does instead" },
	{ re: /hover:(-?translate|scale|-?mt-|shadow)/, why: "hover lift: hover changes colour only" },
	{ re: /\b(violet|purple|indigo)-\d/, why: "violet: the only accent is orange" },
];

/** Lines that may break a rule on purpose; the comment says why. */
const ALLOW = /tokens-allow/;

/** The token problems in these files, after rewriting them onto the tokens first with `fix`. */
export function checkTokens(files: SourceFile[], fix = false): string[] {
	let changed = 0;
	const problems: string[] = [];
	for (const { path, rel, text } of files) {
		if (exempt.has(rel) || path.endsWith(".test.ts") || path.endsWith(".d.ts")) continue;
		let src = text;
		if (fix) {
			const next = rewrite(src, path.endsWith(".css"), TINY.test(rel));
			if (next !== src) {
				writeFileSync(path, next);
				src = next;
				changed++;
			}
		}
		const lines = src.split("\n");
		lines.forEach((line, i) => {
			if (ALLOW.test(line) || ALLOW.test(lines[i - 1] ?? "")) return;
			for (const rule of RULES) {
				if (rule.only && !rule.only.test(path)) continue;
				const m = line.match(rule.re);
				if (!m) continue;
				if (rule.unless?.(m[0], rel)) continue;
				if (rule.why.startsWith("raw hex") && /#\d+\b/.test(m[0]) && !/[a-fA-F]/.test(m[0])) continue;
				problems.push(`${rel}:${i + 1}: ${rule.why} (${m[0]})`);
			}
		});
	}
	if (fix) console.log(`rewrote ${changed} files`);
	if (problems.length) {
		console.error(problems.join("\n"));
		console.error(`\n✗ ${problems.length} token problems. Mark a deliberate exception with a "tokens-allow: <reason>" comment.`);
	} else console.log("tokens ok");
	return problems;
}

if (import.meta.main && checkTokens(sourceFiles(), process.argv.includes("--fix")).length) process.exit(1);
