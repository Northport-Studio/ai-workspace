/**
 * The `canvas` element: a drawing declared as shapes, with numbers and points read from the view's data, drawn on a
 * `<canvas>` by the renderer. The view never brings code: `canvasOps` turns the declaration and the scope into plain
 * draw steps (numbers, a path string, a colour name), and the renderer only replays them.
 *
 *   canvas:
 *     width: 300
 *     height: 120
 *     shapes:
 *       - { shape: polyline, points: "spark(pluck(days, 'opened'), 300, 120)", stroke: accent, lineWidth: 2 }
 *       - { shape: circle, each: days, x: "$index * 75", y: "120 - $item.opened * 10", r: 3, fill: accent }
 */
import { z } from "zod";
import { bindText, bindValue } from "./bind.ts";
import { run, type Scope } from "./expr.ts";

/** The colours a shape may use: the design tokens, so a drawing follows light and dark. */
export const CANVAS_COLORS = ["accent", "accent-subtle", "info", "ok", "warn", "danger", "fg", "muted", "line", "line-strong", "surface", "subtle", "bg", "none"] as const;
export type CanvasColor = (typeof CANVAS_COLORS)[number];
/** The CSS variable a colour name reads. */
export const CANVAS_COLOR_VARS: Record<Exclude<CanvasColor, "none">, string> = {
	accent: "--color-accent",
	"accent-subtle": "--color-accent-subtle",
	info: "--color-info",
	ok: "--color-ok",
	warn: "--color-warn",
	danger: "--color-danger",
	fg: "--color-fg",
	muted: "--color-fg-muted",
	line: "--color-line",
	"line-strong": "--color-line-strong",
	surface: "--color-surface",
	subtle: "--color-bg-subtle",
	bg: "--color-bg",
};

/** A number, or an expression that gives one (`"$index * 20"`). */
const Num = z.union([z.number(), z.string().max(400)]);

export const CanvasShape = z
	.object({
		shape: z.enum(["rect", "circle", "line", "path", "polyline", "polygon", "text"]),
		/** Draw it once for every item of this list, with `$item` and `$index`. */
		each: z.string().max(400).optional(),
		/** Drawn only when this expression is true (per item with `each`). */
		when: z.string().max(400).optional(),
		x: Num.optional(),
		y: Num.optional(),
		w: Num.optional(),
		h: Num.optional(),
		r: Num.optional(),
		x2: Num.optional(),
		y2: Num.optional(),
		/** SVG path data for `path`: `"M0 0 L10 10"`, bindable. */
		d: z.string().max(20_000).optional(),
		/** `"x,y x,y …"`, a list of `[x, y]`, or an expression giving either (`spark(values, 300, 80)`). */
		points: z.union([z.string().max(20_000), z.array(z.tuple([z.number(), z.number()])).max(5000)]).optional(),
		text: z.string().max(400).optional(),
		size: Num.optional(),
		align: z.enum(["start", "center", "end"]).optional(),
		fill: z.union([z.enum(CANVAS_COLORS), z.string().max(400)]).optional(),
		stroke: z.union([z.enum(CANVAS_COLORS), z.string().max(400)]).optional(),
		lineWidth: Num.optional(),
		opacity: Num.optional(),
	})
	.strict();
export type CanvasShape = z.infer<typeof CanvasShape>;

/** One step the renderer replays. Every value is plain: numbers, a path string, a colour name from the tokens. */
export type CanvasOp =
	| { op: "rect"; x: number; y: number; w: number; h: number; r: number; style: CanvasStyle }
	| { op: "circle"; x: number; y: number; r: number; style: CanvasStyle }
	| { op: "path"; d: string; style: CanvasStyle }
	| { op: "lines"; points: [number, number][]; closed: boolean; style: CanvasStyle }
	| { op: "text"; x: number; y: number; text: string; size: number; align: "start" | "center" | "end"; style: CanvasStyle };
export interface CanvasStyle {
	fill: Exclude<CanvasColor, "none"> | null;
	stroke: Exclude<CanvasColor, "none"> | null;
	lineWidth: number;
	opacity: number;
}

const MAX_OPS = 5000;

const numOf = (value: unknown, scope: Scope, fallback = 0): number => {
	const v = typeof value === "string" ? run(value, scope) : value;
	const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
	return Number.isFinite(n) ? n : fallback;
};

/** A colour name, bound when it is an expression; anything that is not a token is no colour. */
const colorOf = (value: unknown, scope: Scope): Exclude<CanvasColor, "none"> | null => {
	if (value === undefined) return null;
	const name = (CANVAS_COLORS as readonly string[]).includes(String(value)) ? String(value) : String(bindValue(`{{${String(value)}}}`, scope) ?? "");
	return name in CANVAS_COLOR_VARS ? (name as Exclude<CanvasColor, "none">) : null;
};

/** `"0,10 5,3"` or `[[0,10],[5,3]]` (or an expression giving either) as points. */
export function pointsOf(value: unknown, scope: Scope): [number, number][] {
	let v = value;
	if (typeof v === "string" && !/^[\d\s.,-]+$/.test(v.trim())) v = run(v, scope);
	if (typeof v === "string")
		return v
			.trim()
			.split(/\s+/)
			.map((pair) => pair.split(",").map(Number) as [number, number])
			.filter((p) => p.length === 2 && p.every(Number.isFinite))
			.slice(0, MAX_OPS);
	if (Array.isArray(v)) return v.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n))).slice(0, MAX_OPS);
	return [];
}

/** The draw steps of a canvas for this scope: shapes repeated over their `each`, values read, colours named. */
export function canvasOps(shapes: CanvasShape[], scope: Scope): CanvasOp[] {
	const ops: CanvasOp[] = [];
	for (const shape of shapes) {
		const items = shape.each ? run(shape.each, scope) : undefined;
		const scopes = shape.each ? (Array.isArray(items) ? items : []).map((item, index) => ({ ...scope, $item: item, $index: index })) : [scope];
		for (const at of scopes) {
			if (ops.length >= MAX_OPS) return ops;
			if (shape.when && !run(shape.when, at)) continue;
			const fill = colorOf(shape.fill ?? (shape.shape === "text" ? "fg" : shape.shape === "line" || shape.shape === "polyline" ? undefined : "accent"), at);
			const stroke = colorOf(shape.stroke ?? (shape.shape === "line" || shape.shape === "polyline" ? "accent" : undefined), at);
			const style: CanvasStyle = { fill, stroke, lineWidth: Math.max(0, Math.min(40, numOf(shape.lineWidth, at, 1))), opacity: Math.max(0, Math.min(1, numOf(shape.opacity, at, 1))) };
			const x = numOf(shape.x, at);
			const y = numOf(shape.y, at);
			switch (shape.shape) {
				case "rect":
					ops.push({ op: "rect", x, y, w: numOf(shape.w, at), h: numOf(shape.h, at), r: Math.max(0, numOf(shape.r, at)), style });
					break;
				case "circle":
					ops.push({ op: "circle", x, y, r: Math.max(0, numOf(shape.r, at, 2)), style });
					break;
				case "line":
					ops.push({ op: "lines", points: [[x, y], [numOf(shape.x2, at), numOf(shape.y2, at)]], closed: false, style });
					break;
				case "polyline":
				case "polygon":
					ops.push({ op: "lines", points: pointsOf(shape.points, at), closed: shape.shape === "polygon", style });
					break;
				case "path": {
					const d = bindText(shape.d ?? "", at);
					// Path data is only numbers, commands and separators: nothing else reaches Path2D.
					if (/^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]*$/.test(d)) ops.push({ op: "path", d, style });
					break;
				}
				case "text":
					ops.push({ op: "text", x, y, text: bindText(shape.text ?? "", at).slice(0, 400), size: Math.max(6, Math.min(96, numOf(shape.size, at, 12))), align: shape.align ?? "start", style });
					break;
			}
		}
	}
	return ops;
}
