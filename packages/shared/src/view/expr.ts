/**
 * The views' expression language: paths, literals, comparisons, `&&`/`||`/`!`, `?:` and a few functions. It is
 * parsed by hand and evaluated over a plain scope, so a mod's view can never run code (no `eval`, no property of
 * a prototype, no calls but the ones listed in `FUNCTIONS`).
 *
 *   len(issues) > 0 && $selection.length == 0
 *   format(sum(payouts, "amount"), "money:EUR")
 *   Status.state == "done" ? "Shipped" : Title.text
 */

export type Scope = Record<string, unknown>;

type Node =
	| { t: "lit"; v: unknown }
	| { t: "path"; parts: string[] }
	| { t: "not"; e: Node }
	| { t: "neg"; e: Node }
	| { t: "bin"; op: string; l: Node; r: Node }
	| { t: "if"; c: Node; a: Node; b: Node }
	| { t: "call"; fn: string; args: Node[] };

export class ExprError extends Error {}

const BLOCKED = new Set(["__proto__", "prototype", "constructor"]);

/** An entity's component data by type, so `$row.Status.state` reads `components.Status.data.state`. */
function componentData(at: object, type: string): unknown {
	const components = (at as { components?: unknown }).components;
	if (!components || typeof components !== "object" || !/^[A-Z]/.test(type) || !Object.hasOwn(components, type)) return undefined;
	const component = (components as Record<string, unknown>)[type];
	return component && typeof component === "object" ? (component as { data?: unknown }).data : undefined;
}

/** A value at a dotted path: `issues.0.Title.text`, `$selection.length`. Unknown or blocked steps give undefined. */
export function valueAt(scope: unknown, path: string | string[]): unknown {
	const parts = Array.isArray(path) ? path : path.split(".").filter(Boolean);
	let at: unknown = scope;
	for (const part of parts) {
		if (at === null || at === undefined || BLOCKED.has(part)) return undefined;
		if (Array.isArray(at) && part === "length") at = at.length;
		else if (typeof at === "string" && part === "length") at = at.length;
		else if (typeof at === "object" && Object.hasOwn(at as object, part)) at = (at as Record<string, unknown>)[part];
		else if (typeof at === "object" && componentData(at, part) !== undefined) at = componentData(at, part);
		else return undefined;
	}
	return at;
}

function tokenize(src: string): string[] {
	const out: string[] = [];
	const re = /\s*(?:(\d+(?:\.\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\$?[A-Za-z_][\w-]*(?:\.(?:[A-Za-z_][\w-]*|\d+))*)|(==|!=|<=|>=|&&|\|\||[<>!?:(),+\-*/%]))/y;
	let i = 0;
	while (i < src.length) {
		if (/^\s*$/.test(src.slice(i))) break;
		re.lastIndex = i;
		const m = re.exec(src);
		if (!m) throw new ExprError(`Cannot read "${src.slice(i, i + 12)}"`);
		out.push(m[1] ?? m[2] ?? m[3] ?? m[4]!);
		i = re.lastIndex;
	}
	return out;
}

const PRECEDENCE: Record<string, number> = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };

/** Parses an expression once; `evaluate` runs it over a scope. Throws `ExprError` on bad input. */
export function parseExpr(src: string): Node {
	if (src.length > 2000) throw new ExprError("Expression too long");
	const tokens = tokenize(src);
	let pos = 0;
	const peek = () => tokens[pos];
	const take = (want?: string) => {
		const tok = tokens[pos++];
		if (tok === undefined || (want && tok !== want)) throw new ExprError(want ? `Expected ${want}` : "Unexpected end");
		return tok;
	};
	const primary = (): Node => {
		const tok = take();
		if (tok === "(") {
			const e = ternary();
			take(")");
			return e;
		}
		if (tok === "!") return { t: "not", e: primary() };
		if (tok === "-") return { t: "neg", e: primary() };
		if (/^\d/.test(tok)) return { t: "lit", v: Number(tok) };
		if (tok[0] === '"' || tok[0] === "'") return { t: "lit", v: tok.slice(1, -1).replace(/\\(.)/g, "$1") };
		if (tok === "true" || tok === "false") return { t: "lit", v: tok === "true" };
		if (tok === "null") return { t: "lit", v: null };
		if (/^\$?[A-Za-z_]/.test(tok)) {
			if (peek() === "(") {
				if (!Object.hasOwn(FUNCTIONS, tok)) throw new ExprError(`No function ${tok}`);
				take("(");
				const args: Node[] = [];
				while (peek() !== ")") {
					args.push(ternary());
					if (peek() === ",") take(",");
					else break;
				}
				take(")");
				return { t: "call", fn: tok, args };
			}
			return { t: "path", parts: tok.split(".") };
		}
		throw new ExprError(`Unexpected ${tok}`);
	};
	const binary = (min: number): Node => {
		let left = primary();
		for (let op = peek(); op && PRECEDENCE[op] && PRECEDENCE[op]! >= min; op = peek()) {
			take();
			left = { t: "bin", op, l: left, r: binary(PRECEDENCE[op]! + 1) };
		}
		return left;
	};
	const ternary = (): Node => {
		const c = binary(1);
		if (peek() !== "?") return c;
		take("?");
		const a = ternary();
		take(":");
		return { t: "if", c, a, b: ternary() };
	};
	const node = ternary();
	if (pos !== tokens.length) throw new ExprError(`Unexpected ${tokens[pos]}`);
	return node;
}

const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const truthy = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : Boolean(v));

/** How `format` says a value: `number`, `percent`, `money:EUR`, `date`, `datetime`, `relative`, `bytes`. */
export function formatValue(value: unknown, how = "text", now: Date = new Date()): string {
	if (value === null || value === undefined) return "";
	const [kind, arg] = how.split(":");
	switch (kind) {
		case "number":
			return Number.isFinite(num(value)) ? num(value).toLocaleString("en", { maximumFractionDigits: 2 }) : String(value);
		case "percent":
			return Number.isFinite(num(value)) ? `${(num(value) * 100).toLocaleString("en", { maximumFractionDigits: 1 })}%` : String(value);
		case "money":
			return Number.isFinite(num(value)) ? num(value).toLocaleString("en", { style: "currency", currency: arg || "USD" }) : String(value);
		case "bytes": {
			const n = num(value);
			if (!Number.isFinite(n)) return String(value);
			const units = ["B", "KB", "MB", "GB", "TB"];
			let i = 0;
			let v = n;
			while (v >= 1024 && i < units.length - 1) (v /= 1024), i++;
			return `${v.toLocaleString("en", { maximumFractionDigits: 1 })} ${units[i]}`;
		}
		case "date":
		case "datetime": {
			const d = new Date(String(value));
			if (Number.isNaN(d.getTime())) return String(value);
			return kind === "date" ? d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", timeZone: "UTC" }) : d.toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
		}
		case "relative": {
			const d = new Date(String(value));
			if (Number.isNaN(d.getTime())) return String(value);
			const s = Math.round((d.getTime() - now.getTime()) / 1000);
			const abs = Math.abs(s);
			const [n, unit] = abs < 60 ? [s, "second"] : abs < 3600 ? [Math.round(s / 60), "minute"] : abs < 86400 ? [Math.round(s / 3600), "hour"] : [Math.round(s / 86400), "day"];
			return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(n as number, unit as Intl.RelativeTimeFormatUnit);
		}
		default:
			return typeof value === "object" ? JSON.stringify(value) : String(value);
	}
}

/** The functions an expression may call. Each takes evaluated values; none can reach outside them. */
const FUNCTIONS: Record<string, (...args: unknown[]) => unknown> = {
	len: (v) => (typeof v === "string" ? v.length : list(v).length),
	sum: (v, field) => list(v).reduce<number>((acc, item) => acc + (num(field ? valueAt(item, String(field)) : item) || 0), 0),
	avg: (v, field) => {
		const items = list(v);
		return items.length ? (FUNCTIONS.sum!(v, field) as number) / items.length : 0;
	},
	min: (v, field) => Math.min(...list(v).map((item) => num(field ? valueAt(item, String(field)) : item)).filter(Number.isFinite)),
	max: (v, field) => Math.max(...list(v).map((item) => num(field ? valueAt(item, String(field)) : item)).filter(Number.isFinite)),
	count: (v, field, value) => list(v).filter((item) => (field ? valueAt(item, String(field)) === value : truthy(item))).length,
	pluck: (v, field) => list(v).map((item) => valueAt(item, String(field))),
	where: (v, field, value) => list(v).filter((item) => valueAt(item, String(field)) === value),
	first: (v) => list(v)[0],
	last: (v) => list(v).at(-1),
	/** `split("a, b")`: a comma-separated text as a list, trimmed, without empty items. */
	split: (v, sep) => String(v ?? "").split(sep === undefined ? "," : String(sep)).map((s) => s.trim()).filter(Boolean),
	/** `union(Tags.tags, "outdated")`: the first list with the others' items added, each once. */
	union: (...lists) => [...new Set(lists.flatMap((v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])))],
	includes: (v, value) => (typeof v === "string" ? v.includes(String(value)) : list(v).includes(value)),
	format: (v, how) => formatValue(v, how === undefined ? "text" : String(how)),
	upper: (v) => String(v ?? "").toUpperCase(),
	lower: (v) => String(v ?? "").toLowerCase(),
	default: (v, fallback) => (v === undefined || v === null || v === "" ? fallback : v),
	// A value by a key that is data, not a name (a mapping's Jira status "In Review" → its Yard status).
	get: (v, key) => (v !== null && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, String(key)) ? (v as Record<string, unknown>)[String(key)] : undefined),
	round: (v, digits) => {
		const f = 10 ** (num(digits) || 0);
		return Math.round(num(v) * f) / f;
	},
	/** `scale(v, 0, 100, 0, 300)`: v from one range to another, for drawing. */
	scale: (v, d0, d1, r0, r1) => {
		const span = num(d1) - num(d0);
		return span === 0 ? num(r0) : num(r0) + ((num(v) - num(d0)) / span) * (num(r1) - num(r0));
	},
	/** `spark(values, 300, 80)`: the points of a line through the values, filling the box (y grows down). */
	spark: (v, w, h) => sparkPoints(list(v).map(num), num(w) || 100, num(h) || 30),
};

/** The points (`"x,y x,y"`) of a line through these numbers inside a `w`×`h` box, with a pixel of room top and bottom. */
export function sparkPoints(values: number[], w: number, h: number): string {
	const ys = values.filter(Number.isFinite).slice(-500);
	if (ys.length === 0) return "";
	const lo = Math.min(...ys);
	const hi = Math.max(...ys);
	const step = ys.length > 1 ? w / (ys.length - 1) : 0;
	const at = (y: number) => (hi === lo ? h / 2 : h - 1 - ((y - lo) / (hi - lo)) * (h - 2));
	const r = (n: number) => Math.round(n * 100) / 100;
	return ys.map((y, i) => `${r(i * step)},${r(at(y))}`).join(" ");
}

export function evaluate(node: Node, scope: Scope): unknown {
	switch (node.t) {
		case "lit":
			return node.v;
		case "path":
			return valueAt(scope, node.parts);
		case "not":
			return !truthy(evaluate(node.e, scope));
		case "neg":
			return -num(evaluate(node.e, scope));
		case "if":
			return truthy(evaluate(node.c, scope)) ? evaluate(node.a, scope) : evaluate(node.b, scope);
		case "call":
			return FUNCTIONS[node.fn]!(...node.args.map((a) => evaluate(a, scope)));
		case "bin": {
			if (node.op === "&&") return truthy(evaluate(node.l, scope)) ? evaluate(node.r, scope) : evaluate(node.l, scope);
			if (node.op === "||") return truthy(evaluate(node.l, scope)) ? evaluate(node.l, scope) : evaluate(node.r, scope);
			const l = evaluate(node.l, scope);
			const r = evaluate(node.r, scope);
			switch (node.op) {
				case "==":
					return l === r || (l != null && r != null && String(l) === String(r));
				case "!=":
					return !(l === r || (l != null && r != null && String(l) === String(r)));
				case "<":
					return num(l) < num(r);
				case ">":
					return num(l) > num(r);
				case "<=":
					return num(l) <= num(r);
				case ">=":
					return num(l) >= num(r);
				case "+":
					return typeof l === "string" || typeof r === "string" ? `${l ?? ""}${r ?? ""}` : num(l) + num(r);
				case "-":
					return num(l) - num(r);
				case "*":
					return num(l) * num(r);
				case "/":
					return num(r) === 0 ? null : num(l) / num(r);
				case "%":
					return num(r) === 0 ? null : num(l) % num(r);
			}
		}
	}
	return undefined;
}

const cache = new Map<string, Node>();

/** Parses (cached) and evaluates; a bad expression gives undefined, never a throw, so one bad view cannot break a page. */
export function run(src: string, scope: Scope): unknown {
	try {
		let node = cache.get(src);
		if (!node) {
			node = parseExpr(src);
			if (cache.size > 2000) cache.clear();
			cache.set(src, node);
		}
		return evaluate(node, scope);
	} catch {
		return undefined;
	}
}

/** `Hello {{ $me.name }}, {{ len(issues) }} open`: text with expressions in double braces. */
export function interpolate(text: string, scope: Scope): string {
	return text.replace(/\{\{([^}]{1,500})\}\}/g, (_, src: string) => {
		const value = run(src.trim(), scope);
		return value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
	});
}
