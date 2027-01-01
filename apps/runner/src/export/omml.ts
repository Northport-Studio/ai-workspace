/**
 * Math for a Word file: the TeX is read by KaTeX (`@yard/shared/math`, the doc's own renderer), drawn as MathML, and
 * that MathML is written as Office Math (OMML), the equations Word edits as its own: rows, letters, numbers and
 * operators, fractions, scripts, roots, sums and integrals with their limits, brackets, matrices, text, accents, bars
 * and braces. TeX KaTeX cannot read, or MathML this does not know, gives null; the caller then writes the TeX.
 */
import { renderMath } from "@yard/shared/math";

/** Text for XML: escaped, and without the control characters XML 1.0 does not allow. */
export const xml = (s: string): string =>
	s
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

export const OMML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math";

interface El {
	name: string;
	attrs: Record<string, string>;
	kids: (El | string)[];
}

/** MathML this writer has no OMML for. */
class Unsupported extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string): string =>
	s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
		if (e[0] !== "#") return ENTITIES[e] ?? all;
		const code = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
		return Number.isFinite(code) ? String.fromCodePoint(code) : all;
	});

/** The `<math>` element of KaTeX's output, read. KaTeX writes well-formed markup with its text escaped. */
export function parseMathml(markup: string): El | null {
	const from = markup.indexOf("<math");
	if (from < 0) return null;
	const root: El = { name: "#root", attrs: {}, kids: [] };
	const stack = [root];
	const tag = /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
	tag.lastIndex = from;
	for (let m = tag.exec(markup); m; m = tag.exec(markup)) {
		const top = stack.at(-1)!;
		if (m[5] !== undefined) {
			top.kids.push(decode(m[5]));
			continue;
		}
		if (m[1]) {
			if (stack.length > 1) stack.pop();
			if (m[2] === "math") break;
			continue;
		}
		const attrs: Record<string, string> = {};
		for (const a of m[3]!.matchAll(/([\w:.-]+)="([^"]*)"/g)) attrs[a[1]!] = decode(a[2]!);
		const el: El = { name: m[2]!, attrs, kids: [] };
		top.kids.push(el);
		if (!m[4]) stack.push(el);
	}
	const math = root.kids[0];
	return typeof math === "object" && math.name === "math" ? math : null;
}

const elements = (el: El): El[] => el.kids.filter((k): k is El => typeof k !== "string");
const textOf = (el: El): string => el.kids.map((k) => (typeof k === "string" ? k : textOf(k))).join("");
const val = (name: string, value: string) => `<m:${name} m:val="${xml(value)}"/>`;
const wrap = (name: string, inner: string) => (inner ? `<m:${name}>${inner}</m:${name}>` : `<m:${name}/>`);

/** Big operators: drawn with their limits as an n-ary (`m:nary`), the expression after them as its body. */
const NARY = new Set(["∑", "∏", "∐", "∫", "∬", "∭", "⨌", "∮", "∯", "∰", "⋃", "⋂", "⋁", "⋀", "⨁", "⨂", "⨀", "⨄", "⨆"]);
/** What ends the body of a big operator: `\sum_i x_i + 1` sums `x_i` only. */
const ENDS_BODY = new Set(["+", "−", "-", "=", "<", ">", "≤", "≥", "≠", "≈", "≡", "∼", "≃", "≅", "∝", ",", ";", "±", "∓", "→", "←", "↔", "⇒", "⇐", "⇔", "⟹", "⟸", "⟺", "∈", "∉", "⊂", "⊆", "⊃", "⊇", "≪", "≫", "≺", "≻"]);
/** TeX's accents, as the combining marks Word puts over a letter. */
const ACCENTS: Record<string, string> = { "^": "̂", ˆ: "̂", ˉ: "̅", "¯": "̅", "~": "̃", "˜": "̃", "˙": "̇", "¨": "̈", "⃗": "⃗", "→": "⃗", "´": "́", "`": "̀", ˇ: "̌", "˘": "̆", "˚": "̊", "←": "⃖" };
/** Stretched marks over or under a group (`\overbrace`, `\underbrace`, arrows). */
const GROUP_CHARS = new Set(["⏞", "⏟", "⎴", "⎵", "⏜", "⏝", "→", "←", "↔", "⇒", "⇐", "⇔"]);
const BARS = new Set(["‾", "¯", "ˉ", "_", "−"]);
/** `mathvariant` as OMML's script and style. */
const VARIANTS: Record<string, { scr?: string; sty?: string }> = {
	normal: { sty: "p" },
	bold: { sty: "b" },
	italic: { sty: "i" },
	"bold-italic": { sty: "bi" },
	"double-struck": { scr: "double-struck", sty: "p" },
	script: { scr: "script", sty: "p" },
	"bold-script": { scr: "script", sty: "b" },
	fraktur: { scr: "fraktur", sty: "p" },
	"bold-fraktur": { scr: "fraktur", sty: "b" },
	"sans-serif": { scr: "sans-serif", sty: "p" },
	"bold-sans-serif": { scr: "sans-serif", sty: "b" },
	"sans-serif-italic": { scr: "sans-serif", sty: "i" },
	"sans-serif-bold-italic": { scr: "sans-serif", sty: "bi" },
	monospace: { scr: "monospace", sty: "p" },
};
const MATH_FONT = `<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>`;

/** A math run. Letters are italic unless the MathML says otherwise; a word (`sin`, `lim`) is upright; text is text. */
function mathRun(el: El, text: string): string {
	if (!text) return "";
	let pr = "";
	if (el.name === "mtext") pr = "<m:nor/>";
	else {
		const variant = VARIANTS[el.attrs.mathvariant ?? ""] ?? (el.name === "mi" ? ([...text].length > 1 ? { sty: "p" } : {}) : /\p{L}/u.test(text) ? { sty: "p" } : {});
		pr = (variant.scr ? val("scr", variant.scr) : "") + (variant.sty ? val("sty", variant.sty) : "");
	}
	return `<m:r>${pr ? `<m:rPr>${pr}</m:rPr>` : ""}${el.name === "mtext" ? "" : MATH_FONT}<m:t xml:space="preserve">${xml(text)}</m:t></m:r>`;
}

/** `el` as a big operator with its limits, or null. */
function naryOf(el: El): { chr: string; under: boolean; sub: El | null; sup: El | null } | null {
	if (el.name === "mo") return NARY.has(textOf(el).trim()) ? { chr: textOf(el).trim(), under: false, sub: null, sup: null } : null;
	const [base, a, b] = elements(el);
	if (!base || base.name !== "mo" || !NARY.has(textOf(base).trim())) return null;
	const chr = textOf(base).trim();
	switch (el.name) {
		case "msub":
			return { chr, under: false, sub: a ?? null, sup: null };
		case "msup":
			return { chr, under: false, sub: null, sup: a ?? null };
		case "msubsup":
			return { chr, under: false, sub: a ?? null, sup: b ?? null };
		case "munder":
			return { chr, under: true, sub: a ?? null, sup: null };
		case "mover":
			return { chr, under: true, sub: null, sup: a ?? null };
		case "munderover":
			return { chr, under: true, sub: a ?? null, sup: b ?? null };
	}
	return null;
}

const endsBody = (el: El) => (el.name === "mo" && ENDS_BODY.has(textOf(el).trim())) || (el.name === "mspace" && el.attrs.linebreak === "newline");

/** A row of MathML elements: a big operator takes what follows it, up to the next `+`, `=` or the like, as its body. */
function row(nodes: readonly El[]): string {
	let out = "";
	for (let i = 0; i < nodes.length; i++) {
		const nary = naryOf(nodes[i]!);
		if (!nary) {
			out += node(nodes[i]!);
			continue;
		}
		let end = i + 1;
		while (end < nodes.length && !endsBody(nodes[end]!)) end++;
		const pr = val("chr", nary.chr) + val("limLoc", nary.under ? "undOvr" : "subSup") + (nary.sub ? "" : val("subHide", "1")) + (nary.sup ? "" : val("supHide", "1"));
		out += `<m:nary><m:naryPr>${pr}</m:naryPr>${wrap("sub", nary.sub ? arg(nary.sub) : "")}${wrap("sup", nary.sup ? arg(nary.sup) : "")}${wrap("e", row(nodes.slice(i + 1, end)))}</m:nary>`;
		i = end - 1;
	}
	return out;
}

const arg = (el: El | undefined): string => (el ? row([el]) : "");

/** `\left( … \right)` is a row whose first or last element is a fence (a `\big` one has a fixed size and is a plain operator). */
const isFence = (el: El | undefined) => el?.name === "mo" && el.attrs.fence === "true" && el.attrs.minsize === undefined;

function mrow(el: El): string {
	const kids = elements(el);
	const open = isFence(kids[0]);
	const close = kids.length > (open ? 1 : 0) && isFence(kids.at(-1));
	if (!open && !close) return row(kids);
	const inner = kids.slice(open ? 1 : 0, close ? -1 : undefined);
	const pr = val("begChr", open ? textOf(kids[0]!).trim() : "") + val("endChr", close ? textOf(kids.at(-1)!).trim() : "");
	return `<m:d><m:dPr>${pr}</m:dPr>${wrap("e", row(inner))}</m:d>`;
}

/** `\hat x`, `\overline{AB}`, `\overbrace{…}`, `\lim_{x\to 0}`, `\xrightarrow{f}`: a mark or a limit over or under a base. */
function overUnder(el: El, over: El | undefined, under: El | undefined): string {
	const base = elements(el)[0];
	const mark = (over ?? under)!;
	const chr = mark.name === "mo" ? textOf(mark).trim() : "";
	const pos = over ? "top" : "bot";
	if (!(over && under) && chr) {
		if (BARS.has(chr) && mark.attrs.stretchy === "true") return `<m:bar><m:barPr>${val("pos", pos)}</m:barPr>${wrap("e", arg(base))}</m:bar>`;
		if (GROUP_CHARS.has(chr) && mark.attrs.stretchy === "true") return `<m:groupChr><m:groupChrPr>${val("chr", chr)}${val("pos", pos)}${val("vertJc", over ? "bot" : "top")}</m:groupChrPr>${wrap("e", arg(base))}</m:groupChr>`;
		const accent = ACCENTS[chr] ?? (/^[̀-ͯ⃐-⃿]$/.test(chr) ? chr : undefined);
		if (over && el.attrs.accent === "true" && accent) return `<m:acc><m:accPr>${val("chr", accent)}</m:accPr>${wrap("e", arg(base))}</m:acc>`;
	}
	let out = arg(base);
	if (under) out = `<m:limLow>${wrap("e", out)}${wrap("lim", arg(under))}</m:limLow>`;
	if (over) out = `<m:limUpp>${wrap("e", out)}${wrap("lim", arg(over))}</m:limUpp>`;
	return out;
}

function table(el: El): string {
	const rows = elements(el);
	if (rows.some((r) => r.name !== "mtr")) throw new Unsupported(el.name);
	const cells = rows.map((r) => elements(r).filter((c) => c.name === "mtd"));
	const cols = Math.max(1, ...cells.map((c) => c.length));
	const align = (el.attrs.columnalign ?? "center").split(/\s+/);
	const jc = (i: number) => (align[Math.min(i, align.length - 1)] === "left" ? "left" : align[Math.min(i, align.length - 1)] === "right" ? "right" : "center");
	const mcs = Array.from({ length: cols }, (_, i) => `<m:mc><m:mcPr>${val("count", "1")}${val("mcJc", jc(i))}</m:mcPr></m:mc>`).join("");
	const body = cells.map((r) => `<m:mr>${Array.from({ length: cols }, (_, i) => wrap("e", r[i] ? row(elements(r[i]!)) : "")).join("")}</m:mr>`).join("");
	return `<m:m><m:mPr><m:mcs>${mcs}</m:mcs></m:mPr>${body}</m:m>`;
}

/** Invisible operators (function application, invisible times and separator): Word needs none of them. */
const INVISIBLE = /[⁡-⁤]/g;

function node(el: El): string {
	const kids = elements(el);
	switch (el.name) {
		case "semantics":
		case "mstyle":
		case "mpadded":
			return row(kids.filter((k) => k.name !== "annotation" && k.name !== "annotation-xml"));
		case "mrow":
			return mrow(el);
		case "mi":
		case "mn":
		case "mo":
		case "mtext":
		case "ms":
			// `\overset{!}{=}` is an operator made of elements.
			return kids.length ? row(kids) : mathRun(el, textOf(el).replace(INVISIBLE, ""));
		case "mspace": {
			if (el.attrs.linebreak === "newline") throw new Unsupported("line break");
			const em = Number.parseFloat(el.attrs.width ?? "0");
			return em > 0 ? mathRun({ name: "mo", attrs: {}, kids: [] }, em >= 0.9 ? " " : " ") : "";
		}
		case "mfrac": {
			const noBar = /^0(\.0+)?([a-z]+)?$/.test(el.attrs.linethickness ?? "");
			return `<m:f>${noBar ? `<m:fPr>${val("type", "noBar")}</m:fPr>` : ""}${wrap("num", arg(kids[0]))}${wrap("den", arg(kids[1]))}</m:f>`;
		}
		case "msup":
			return `<m:sSup>${wrap("e", arg(kids[0]))}${wrap("sup", arg(kids[1]))}</m:sSup>`;
		case "msub":
			return `<m:sSub>${wrap("e", arg(kids[0]))}${wrap("sub", arg(kids[1]))}</m:sSub>`;
		case "msubsup":
			return `<m:sSubSup>${wrap("e", arg(kids[0]))}${wrap("sub", arg(kids[1]))}${wrap("sup", arg(kids[2]))}</m:sSubSup>`;
		case "msqrt":
			return `<m:rad><m:radPr>${val("degHide", "1")}</m:radPr><m:deg/>${wrap("e", row(kids))}</m:rad>`;
		case "mroot":
			return `<m:rad>${wrap("deg", arg(kids[1]))}${wrap("e", arg(kids[0]))}</m:rad>`;
		case "mover":
			return overUnder(el, kids[1], undefined);
		case "munder":
			return overUnder(el, undefined, kids[1]);
		case "munderover":
			return overUnder(el, kids[2], kids[1]);
		case "mtable":
			return table(el);
		case "menclose":
			if (el.attrs.notation !== "box") throw new Unsupported(`menclose ${el.attrs.notation}`);
			return `<m:borderBox>${wrap("e", row(kids))}</m:borderBox>`;
		case "mphantom":
			return `<m:phant>${wrap("e", row(kids))}</m:phant>`;
		default:
			throw new Unsupported(el.name);
	}
}

/** The MathML KaTeX draws for `latex`, or null when the TeX does not read. */
function mathml(latex: string, display: boolean): El | null {
	if (!latex.trim()) return null;
	const { html, error } = renderMath(latex, { display, output: "mathml" });
	return error ? null : parseMathml(html);
}

function convert<T>(latex: string, display: boolean, write: (math: El) => T): T | null {
	const math = mathml(latex, display);
	if (!math) return null;
	try {
		return write(math);
	} catch (error) {
		if (error instanceof Unsupported) return null;
		throw error;
	}
}

/** Math in a line of text (`$…$`) as `m:oMath`, or null when it has no OMML (the caller writes the TeX). */
export const ommlInline = (latex: string): string | null => convert(latex, false, (math) => `<m:oMath>${row(elements(math))}</m:oMath>`);

/**
 * A math block (`$$…$$`) as `m:oMathPara`, the content of a paragraph of its own, or null. A `\\` at the top level
 * starts a new line: each line is an `m:oMath` of the block.
 */
export const ommlBlock = (latex: string): string | null =>
	convert(latex, true, (math) => {
		const semantics = elements(math)[0];
		const top = semantics?.name === "semantics" ? elements(semantics)[0] : semantics;
		const lines: El[][] = [[]];
		if (top?.name === "mrow" && !isFence(elements(top)[0]) && !isFence(elements(top).at(-1))) {
			for (const kid of elements(top)) {
				if (kid.name === "mspace" && kid.attrs.linebreak === "newline") lines.push([]);
				else lines.at(-1)!.push(kid);
			}
		} else if (top) lines[0]!.push(top);
		return `<m:oMathPara>${lines.map((line) => `<m:oMath>${row(line)}</m:oMath>`).join("")}</m:oMathPara>`;
	});
