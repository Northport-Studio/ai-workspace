/**
 * The `svg` element: markup a mod or the AI writes, drawn with the view's data. It is never handed to the browser as
 * written: `parseSvg` reads it into a tree of allowed elements and attributes (no scripts, no event handlers, no
 * `foreignObject`, no links or pictures from outside, no `style`), and `renderSvg` writes that tree back out with
 * every bound value escaped and checked again. Pure, so the server, the CLI and the browser read it the same way.
 *
 *   <svg viewBox="0 0 100 40">
 *     <rect data-each="bars" x="{{ $index * 20 }}" y="{{ 40 - $item.v }}" width="16" height="{{ $item.v }}" fill="accent" />
 *   </svg>
 */
import { interpolate, run, type Scope } from "./expr.ts";

export interface SvgElement {
	tag: string;
	attrs: [string, string][];
	children: SvgChild[];
}
export type SvgChild = SvgElement | { text: string };

const ELEMENTS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "title", "desc", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "symbol", "use", "marker"]);

/** Named so the refusal says why, not just "not allowed". */
const REFUSED: Record<string, string> = {
	script: "scripts do not run in a view",
	foreignobject: "foreignObject could hold HTML",
	iframe: "use a frame element instead",
	image: "pictures from outside are not loaded; draw it, or use an image element",
	a: "links are not followed from a drawing",
	style: "use attributes, not a style sheet",
	animate: "animations can change links",
	animatetransform: "animations can change links",
	animatemotion: "animations can change links",
	set: "set can change links",
	feimage: "pictures from outside are not loaded",
};

const ATTRS = new Set(
	"id x y x1 y1 x2 y2 cx cy r rx ry fx fy width height d points transform viewBox preserveAspectRatio fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity stroke-miterlimit fill-opacity fill-rule clip-rule opacity offset stop-color stop-opacity font-size font-weight font-family font-style text-anchor dominant-baseline alignment-baseline letter-spacing dx dy rotate textLength lengthAdjust gradientUnits gradientTransform spreadMethod clip-path clipPathUnits mask maskUnits marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient patternUnits patternTransform href xlink:href role aria-label aria-hidden vector-effect pathLength visibility display".split(
		" ",
	),
);
/** Said and then left out: they change nothing a person sees. */
const IGNORED = new Set(["xmlns", "xmlns:xlink", "version", "class", "data-key"]);

/** Colours a drawing may name, which follow the theme: `fill="accent"`. The plain aliases (`--accent`), set on :root; `@theme inline` never writes `--color-*` out. */
export const SVG_COLORS: Record<string, string> = {
	accent: "var(--accent)",
	"accent-subtle": "var(--accent-subtle)",
	info: "var(--info)",
	ok: "var(--ok)",
	warn: "var(--warn)",
	danger: "var(--danger)",
	fg: "var(--text)",
	muted: "var(--text-muted)",
	line: "var(--line)",
	"line-strong": "var(--line-strong)",
	surface: "var(--surface)",
	subtle: "var(--bg-subtle)",
	bg: "var(--bg)",
};
const COLOR_ATTRS = new Set(["fill", "stroke", "stop-color"]);

const MAX_PARSED = 2000;
const MAX_DRAWN = 5000;

export class SvgError extends Error {}

/** An attribute's value, or the reason it is refused. Run on the written value and again once it is bound. */
function checkValue(name: string, value: string): string | null {
	if (/javascript:|data:|vbscript:/i.test(value.replace(/\s+/g, ""))) return `${name} may not hold a script or a data address`;
	if ((name === "href" || name === "xlink:href") && !value.startsWith("#") && !value.startsWith("{{")) return `${name} may only point inside the drawing (#id)`;
	for (const m of value.matchAll(/url\(\s*['"]?([^)'"]*)/gi)) if (!m[1]!.trim().startsWith("#")) return `${name} may only use url(#id) from inside the drawing`;
	return null;
}

const ATTR_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([A-Za-z][\w:.-]*)\s*>|<([A-Za-z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g;

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

export interface ParsedSvg {
	nodes: SvgChild[];
	/** What was left out and why. `strict` turns the first into a throw. */
	problems: string[];
}

/**
 * Reads markup into allowed elements. With `strict` (a view being checked) the first thing it would leave out is an
 * error naming it; without (drawing), it is left out and the rest is drawn.
 */
export function parseSvg(markup: string, strict = false): ParsedSvg {
	if (markup.length > 100_000) throw new SvgError("the drawing is longer than 100000 characters");
	const problems: string[] = [];
	const refuse = (message: string) => {
		if (strict) throw new SvgError(message);
		problems.push(message);
	};
	const root: SvgElement = { tag: "#root", attrs: [], children: [] };
	const stack: SvgElement[] = [root];
	/** Inside a refused element: everything up to its end is dropped. */
	let skipping: { tag: string; depth: number } | null = null;
	let count = 0;
	for (const m of markup.matchAll(TOKEN_RE)) {
		const [whole, close, open, rawAttrs, selfClose, text, stray] = m;
		if (whole.startsWith("<!") || whole.startsWith("<?")) {
			if (whole.startsWith("<![CDATA[")) refuse("CDATA is not read in a drawing");
			continue;
		}
		if (stray) {
			refuse("a stray < in the drawing");
			continue;
		}
		if (text !== undefined) {
			if (skipping) continue;
			const top = stack.at(-1)!;
			if (text.trim()) {
				if (top.tag === "#root") refuse("text outside an element");
				else top.children.push({ text: decode(text) });
			}
			continue;
		}
		if (close) {
			if (skipping) {
				if (close.toLowerCase() === skipping.tag && --skipping.depth === 0) skipping = null;
				continue;
			}
			const at = stack.findLastIndex((el) => el.tag === close);
			if (at > 0) stack.length = at;
			continue;
		}
		const tag = open!;
		const lower = tag.toLowerCase();
		if (skipping) {
			if (lower === skipping.tag && !selfClose) skipping.depth++;
			continue;
		}
		if (!ELEMENTS.has(tag)) {
			refuse(`<${tag}> is not allowed in a drawing${REFUSED[lower] ? `: ${REFUSED[lower]}` : ""}`);
			if (!selfClose) skipping = { tag: lower, depth: 1 };
			continue;
		}
		if (++count > MAX_PARSED) {
			refuse(`more than ${MAX_PARSED} elements`);
			break;
		}
		const attrs: [string, string][] = [];
		for (const a of (rawAttrs ?? "").matchAll(ATTR_RE)) {
			const name = a[1]!;
			const value = decode(a[2] ?? a[3] ?? a[4] ?? "");
			if (IGNORED.has(name)) continue;
			if (/^on/i.test(name)) {
				refuse(`${name} on <${tag}>: drawings do not run code`);
				continue;
			}
			if (name === "style") {
				refuse(`style on <${tag}>: use attributes such as fill and stroke`);
				continue;
			}
			if (name === "data-each") {
				attrs.push([name, value]);
				continue;
			}
			if (!ATTRS.has(name)) {
				refuse(`${name} on <${tag}> is not allowed`);
				continue;
			}
			const why = checkValue(name, value);
			if (why) {
				refuse(why);
				continue;
			}
			attrs.push([name, value]);
		}
		const el: SvgElement = { tag, attrs, children: [] };
		stack.at(-1)!.children.push(el);
		if (!selfClose) stack.push(el);
	}
	return { nodes: root.children, problems };
}

/** Throws `SvgError` naming the first thing a drawing may not hold. */
export function checkSvg(markup: string): void {
	parseSvg(markup, true);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The drawing as markup, with its data: `{{ }}` in attributes and text read from the scope, `data-each` repeating an
 * element for every item (`$item`, `$index`). What a bound value turns into is checked again and escaped, so data can
 * never add an element, a handler or an outside link.
 */
export function renderSvg(nodes: SvgChild[], scope: Scope, box: { width?: number; height?: number; title?: string } = {}): string {
	let drawn = 0;
	const walk = (child: SvgChild, at: Scope): string => {
		if (++drawn > MAX_DRAWN) return "";
		if ("text" in child) return esc(interpolate(child.text, at));
		const each = child.attrs.find(([name]) => name === "data-each")?.[1];
		if (each !== undefined) {
			const items = run(each, at);
			const list = Array.isArray(items) ? items.slice(0, 1000) : [];
			const one: SvgElement = { ...child, attrs: child.attrs.filter(([name]) => name !== "data-each") };
			return list.map((item, index) => walk(one, { ...at, $item: item, $index: index })).join("");
		}
		let attrs = "";
		for (const [name, raw] of child.attrs) {
			let value = raw.includes("{{") ? interpolate(raw, at) : raw;
			if (checkValue(name, value)) continue;
			if (COLOR_ATTRS.has(name) && SVG_COLORS[value]) value = SVG_COLORS[value]!;
			attrs += ` ${name}="${esc(value)}"`;
		}
		const inner = child.children.map((kid) => walk(kid, at)).join("");
		return `<${child.tag}${attrs}>${inner}</${child.tag}>`;
	};
	const label = box.title ? ` role="img" aria-label="${esc(box.title)}"` : ' aria-hidden="true"';
	const only = nodes.length === 1 && !("text" in nodes[0]!) && nodes[0]!.tag === "svg" ? nodes[0] : null;
	if (only) {
		// The outer <svg> gets the namespace and the label, and fills the width it is given (its viewBox keeps the shape).
		const outer: SvgElement = { ...only, attrs: only.attrs.filter(([name]) => name !== "width" && name !== "height") };
		if (!outer.attrs.some(([name]) => name === "viewBox")) outer.attrs.push(["viewBox", `0 0 ${box.width ?? 300} ${box.height ?? 150}`]);
		return walk(outer, scope).replace(/^<svg/, `<svg xmlns="http://www.w3.org/2000/svg"${label} width="100%"`);
	}
	const view = `0 0 ${box.width ?? 300} ${box.height ?? 150}`;
	return `<svg xmlns="http://www.w3.org/2000/svg"${label} width="100%" viewBox="${view}">${nodes.map((n) => walk(n, scope)).join("")}</svg>`;
}
