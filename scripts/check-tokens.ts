/**
 * Design tokens only (docs/design/tokens.md).
 *
 *   bun run scripts/check-tokens.ts         fail on anything off the token set
 *   bun run scripts/check-tokens.ts --fix   rewrite what it can onto the tokens first
 *
 * Checked in apps/web/src and packages/shared/ui: arbitrary text sizes (`text-[13px]`), arbitrary radii
 * (`rounded-[8px]`), tracking, the removed colour names (`text-fg-5`, `bg-hover-2`, violet, …), raw hex in
 * components, and CSS font sizes below the smallest step. `--fix` maps sizes to the type scale (anything
 * under 14px becomes `text-small`), radii to `rounded-control` / `rounded-panel`, and the old colour names
 * to the semantic aliases. tokens.css itself is the one place values live.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const dirs = ["apps/web/src", "packages/shared/ui"].map((d) => join(root, d));
const fix = process.argv.includes("--fix");

/** Files that hold values by design: the tokens, and generated syntax themes built from them. */
const exempt = new Set(["packages/shared/ui/tokens.css"]);
/** The "Just for fun" themes (lib/themes): raw colours, 12px type and odd radii are the point of a skin. */
const exemptDirs = ["apps/web/src/lib/themes/"];

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path, out);
		else if (/\.(svelte|ts|css)$/.test(name) && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")) out.push(path);
	}
	return out;
}

// ---- Type scale ------------------------------------------------------------------------------

/** A pixel size to its step. Nothing goes below `small`. */
function step(px: number): string {
	if (px <= 14.5) return "small";
	if (px <= 17) return "body";
	if (px <= 19) return "reading";
	if (px <= 22) return "h3";
	if (px <= 28) return "h2";
	if (px <= 38) return "h1";
	return "display";
}

const REM: Record<string, string> = {
	small: "0.875rem",
	body: "1rem",
	reading: "1.125rem",
	h3: "1.25rem",
	h2: "1.5rem",
	h1: "2rem",
	display: "2.75rem",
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

function rewrite(src: string, isCss: boolean): string {
	let out = src;
	// Classes, wherever they are written (attributes, cx() calls, objects, multi-line templates).
	out = out.replace(/(?<![\w-])((?:[\w-]+(?:\[[^\]]*\])?:)*)text-\[(clamp\([^\]]+\)|[0-9.]+px)\]/g, (m, v: string, size: string) => {
		const px = sizeOf(size);
		return px == null ? m : `${v}text-${step(px)}`;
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
		return px == null ? m : `font-size: ${REM[step(px)]}`;
	});
	out = out.replace(/font:\s*(\d{3}\s+)?([0-9.]+)px\/([0-9.]+)/g, (_m, w = "", px: string) => {
		const s = step(Number(px));
		return `font: ${w}${REM[s]}/${s === "small" ? "1.25rem" : "1.5"}`;
	});
	out = out.replace(/border-radius:\s*([0-9.]+)px/g, (_m, px: string) => `border-radius: var(--radius-${Number(px) >= 8 ? "panel" : "control"})`);
	out = out.split("\n").map(mapVar).join("\n");
	out = out.replace(/var\(--shadow-(popover|menu|toolbar|bar|toast|dialog)\)/g, "var(--shadow-overlay)");
	void isCss;
	return out;
}

// ---- Checking --------------------------------------------------------------------------------

const removed = Object.keys(COLORS).filter((n) => !n.startsWith("avatar-") && n !== "accent" && n !== "bg");
const removedRe = new RegExp(`(?<![\\w-])(?:${prefixes.join("|")})-(?:${removed.map((n) => n.replace(/-/g, "\\-")).join("|")})(?![\\w-])|--color-(?:${removed.map((n) => n.replace(/-/g, "\\-")).join("|")})\\b`);

const RULES: { re: RegExp; why: string; only?: RegExp }[] = [
	{ re: /(?<![\w-])text-\[\d[^\]]*\]/, why: "arbitrary text size: use text-small, text-body, text-reading, text-h3, text-h2, text-h1 or text-display" },
	{ re: /(?<![\w-])text-\[clamp/, why: "arbitrary text size: use a step of the type scale" },
	{ re: /(?<![\w-])rounded(-[a-z]+)?-\[/, why: "arbitrary radius: use rounded-control, rounded-panel or rounded-full" },
	{ re: /(?<![\w-])tracking-/, why: "letter spacing: the type scale uses normal tracking" },
	{ re: /(?<![\w-])uppercase(?![\w-])/, why: "all caps: write labels in sentence case" },
	{ re: /letter-spacing\s*:/, why: "letter spacing: the type scale uses normal tracking" },
	{ re: /font-size:\s*([0-9]|1[0-3](\.\d+)?)px|font-size:\s*0\.[0-7]\d*rem/, why: "font size below 14px" },
	{ re: /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/, why: "raw hex colour: use a token", only: /\.svelte$|\.css$/ },
	{ re: removedRe, why: "removed colour token: see docs/design/tokens.md" },
	{ re: /(?:linear|radial)-gradient\(/, why: "gradient: surfaces are flat" },
	{ re: /backdrop-(?:blur|filter)/, why: "blur: surfaces are flat" },
	{ re: /animate-pulse/, why: "pulse: running states use a still icon with text" },
	{ re: /\bsparkle|"✨"|✨/, why: "sparkle: say what the action does instead" },
	{ re: /hover:(-?translate|scale|-?mt-|shadow)/, why: "hover lift: hover changes colour only" },
	{ re: /\b(violet|purple|indigo)-\d/, why: "violet: the only accent is orange" },
];

/** Lines that may break a rule on purpose; the comment says why. */
const ALLOW = /tokens-allow/;

let changed = 0;
const problems: string[] = [];
for (const dir of dirs) {
	for (const path of walk(dir)) {
		const rel = relative(root, path);
		if (exempt.has(rel) || exemptDirs.some((dir) => rel.startsWith(dir))) continue;
		let src = readFileSync(path, "utf8");
		if (fix) {
			const next = rewrite(src, path.endsWith(".css"));
			if (next !== src) {
				writeFileSync(path, next);
				src = next;
				changed++;
			}
		}
		const lines = src.split("\n");
		lines.forEach((line, i) => {
			if (ALLOW.test(line) || ALLOW.test(lines[i - 1] ?? "")) return;
			if (/href="#|#L\d|&#|#\d{2,}\b/.test(line) && !/#[0-9a-fA-F]{6}\b/.test(line)) {
				// Anchors, line links and issue numbers are not colours.
			}
			for (const rule of RULES) {
				if (rule.only && !rule.only.test(path)) continue;
				const m = line.match(rule.re);
				if (!m) continue;
				if (rule.why.startsWith("raw hex") && /#\d+\b/.test(m[0]) && !/[a-fA-F]/.test(m[0])) continue;
				problems.push(`${rel}:${i + 1}: ${rule.why} (${m[0]})`);
			}
		});
	}
}

if (fix) console.log(`rewrote ${changed} files`);
if (problems.length) {
	console.error(problems.join("\n"));
	console.error(`\n✗ ${problems.length} token problems. Mark a deliberate exception with a "tokens-allow: <reason>" comment.`);
	process.exit(1);
}
console.log("tokens ok");
