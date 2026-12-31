/**
 * An example's `params` as live controls: a number becomes a slider, a colour a colour well, a boolean a switch, a
 * list of options a select. Pure: the viewer keeps the values, the viewport and the sandbox are sent them.
 */
import type { ExampleParam } from "./manifest.ts";

export type ParamValue = number | string | boolean;
export type ParamValues = Record<string, ParamValue>;

interface Base {
	key: string;
	label: string;
}
export type ParamControl =
	| (Base & { kind: "slider"; min: number; max: number; step: number; unit?: string; value: number })
	| (Base & { kind: "color"; value: string })
	| (Base & { kind: "toggle"; value: boolean })
	| (Base & { kind: "select"; options: { value: string; label: string }[]; value: string })
	| (Base & { kind: "text"; value: string });

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `cluster_depth` → `Cluster depth`, `lanternAlpha` → `Lantern alpha`. */
export function labelOf(key: string): string {
	const words = key
		.replace(/^u(?=[A-Z])/, "")
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.trim()
		.toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Decimal places a step needs: 1 → 0, 0.05 → 2. */
export function decimals(step: number): number {
	if (!Number.isFinite(step) || step >= 1) return 0;
	const text = String(step);
	const exp = /e-(\d+)$/.exec(text);
	if (exp) return Number(exp[1]);
	return text.split(".")[1]?.length ?? 0;
}

/** Room for a slider whose manifest gives only some of min, max and step. */
function range(p: ExampleParam, value: number): { min: number; max: number; step: number } {
	const min = p.min ?? Math.min(0, value);
	let max = p.max ?? (value > 0 ? (Number.isInteger(value) && value >= 2 ? value * 2 : Math.max(1, value * 2)) : min + 1);
	if (max <= min) max = min + 1;
	const whole = Number.isInteger(min) && Number.isInteger(max) && Number.isInteger(value) && max - min >= 2;
	return { min, max, step: p.step ?? (whole ? 1 : Number(((max - min) / 100).toPrecision(1))) };
}

/** Which control a param is: its `type`, else read from its default and options. */
export function controlKind(p: ExampleParam): ParamControl["kind"] {
	if (p.options?.length) return "select";
	if (p.type === "number") return "slider";
	if (p.type === "color") return "color";
	if (p.type === "boolean") return "toggle";
	if (p.type === "select") return "text";
	if (p.type === "text") return "text";
	if (typeof p.default === "boolean") return "toggle";
	if (typeof p.default === "number" || p.min !== undefined || p.max !== undefined) return "slider";
	if (typeof p.default === "string" && HEX.test(p.default)) return "color";
	return "text";
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The controls for these params, set to `values` where given (a variant's, the person's) and to the defaults otherwise. */
export function paramsToControls(params: readonly ExampleParam[], values: Readonly<ParamValues> = {}): ParamControl[] {
	return params.map((p): ParamControl => {
		const label = p.label ?? labelOf(p.key);
		const given = values[p.key];
		const kind = controlKind(p);
		if (kind === "slider") {
			const start = typeof given === "number" ? given : typeof p.default === "number" ? p.default : (p.min ?? 0);
			const r = range(p, typeof p.default === "number" ? p.default : start);
			return { kind, key: p.key, label, ...r, unit: p.unit, value: clamp(start, r.min, r.max) };
		}
		if (kind === "toggle") return { kind, key: p.key, label, value: typeof given === "boolean" ? given : p.default === true };
		if (kind === "color") {
			const value = typeof given === "string" && HEX.test(given) ? given : typeof p.default === "string" && HEX.test(p.default) ? p.default : "#ffffff";
			return { kind, key: p.key, label, value: value.toLowerCase() };
		}
		if (kind === "select") {
			const options = (p.options ?? []).map((o) => (typeof o === "string" ? { value: o, label: o } : { value: o.value, label: o.label ?? o.value }));
			const want = typeof given === "string" ? given : String(p.default ?? "");
			return { kind, key: p.key, label, options, value: options.some((o) => o.value === want) ? want : (options[0]?.value ?? "") };
		}
		return { kind: "text", key: p.key, label, value: typeof given === "string" ? given : String(p.default ?? "") };
	});
}

/** Every param's starting value, with a variant's own over the example's. */
export function defaultValues(params: readonly ExampleParam[], over: Readonly<ParamValues> = {}): ParamValues {
	return Object.fromEntries(paramsToControls(params, over).map((c) => [c.key, c.value]));
}

/** The value as the inspector shows it: `180`, `0.35`, `4×`, `14 px`, `on`. */
export function formatControl(c: ParamControl): string {
	if (c.kind === "slider") {
		const n = c.value.toFixed(decimals(c.step));
		if (!c.unit) return n;
		return /^[×x%]$/.test(c.unit) ? `${n}${c.unit}` : `${n} ${c.unit}`;
	}
	if (c.kind === "toggle") return c.value ? "on" : "off";
	if (c.kind === "select") return c.options.find((o) => o.value === c.value)?.label ?? c.value;
	return c.value;
}

/** `#ffb347` → `[1, 0.70, 0.28]` (sRGB, 0–1). */
export function hexToRgb(hex: string): [number, number, number] {
	let h = hex.replace("#", "");
	if (h.length === 3) h = [...h].map((c) => c + c).join("");
	const n = Number.parseInt(h, 16);
	if (!HEX.test(`#${h}`) || Number.isNaN(n)) return [1, 1, 1];
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** The uniform a param sets in a shader: its own name, else `u` + the key (`lights` → `uLights`). */
export const uniformName = (p: Pick<ExampleParam, "key" | "uniform">): string => p.uniform ?? `u${p.key.charAt(0).toUpperCase()}${p.key.slice(1).replace(/[_-](\w)/g, (_, c: string) => c.toUpperCase())}`;

/** A uniform's value: a number, a 0/1 for a switch, an RGB triple for a colour, the option's index for a select. */
export function uniformValue(c: ParamControl): number | [number, number, number] | null {
	if (c.kind === "slider") return c.value;
	if (c.kind === "toggle") return c.value ? 1 : 0;
	if (c.kind === "color") return hexToRgb(c.value);
	if (c.kind === "select") return Math.max(0, c.options.findIndex((o) => o.value === c.value));
	return null;
}
