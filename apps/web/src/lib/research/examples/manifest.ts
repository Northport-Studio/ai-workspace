/**
 * An example's manifest (`example.json` in a `.yard/research/examples/<slug>.yexample/` bundle) as the viewer reads
 * it, and the pure helpers around it. `GET /research/examples/{id}` answers with the manifest and a URL per file.
 *
 * The wire shape is the contract's (`ExampleManifest` in @yard/shared/contract, `yard/example@1`: params and
 * measurements as records by name, citations as source numbers). The viewer reads it into the fuller shape below,
 * which also takes what an agent may add to the file (variants, a summary, units, pass/fail, where it was measured):
 * `parseManifest` reads either leniently, since agents write it; `exampleFromDetail` reads the API's answer.
 */
import { EXAMPLE_KINDS, type ExampleManifest as ContractManifest, type ResearchExampleDetail } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";
import { labelOf } from "./params.ts";

export { EXAMPLE_KINDS };
export type { ContractManifest };
export type KnownExampleKind = (typeof EXAMPLE_KINDS)[number];
export type ExampleKind = KnownExampleKind | (string & {});

/** The kinds the three.js viewport opens; `web` opens in the sandbox, anything else as its files. */
export const THREE_KINDS: ReadonlySet<string> = new Set(["scene", "model", "animation", "material", "shader", "test"]);

export type ParamType = "number" | "color" | "boolean" | "select" | "text";

/** One live control of the example: a uniform of a shader, a material's property, a variable of a web example. */
export interface ExampleParam {
	key: string;
	label?: string;
	type?: ParamType;
	default?: number | string | boolean;
	min?: number;
	max?: number;
	step?: number;
	/** Shown after the number: `px`, `ms`, `×`. */
	unit?: string;
	options?: (string | { value: string; label?: string })[];
	/** The shader uniform it sets (`uLights`); the key with a `u` when left out. */
	uniform?: string;
}

/** One number the agent measured, on a device, in a run; `variant` when it belongs to one side of an A/B. */
export interface ExampleMeasurement {
	label: string;
	value: number | string;
	unit?: string;
	variant?: string;
	/** Lower is better (a frame time) or higher (a contrast ratio): which of two variants wins. */
	better?: "lower" | "higher";
	/** It passed or failed the example's check (a contrast threshold, a frame budget). */
	pass?: boolean;
}

/** Where the example was measured. */
export interface ExampleMeasured {
	device?: string;
	run?: string;
	at?: string;
}

/** A source of the research doc the example backs, by its number there, and where the doc cites the example. */
export interface ExampleCitation {
	/** The source's number in the research doc (`[3]`). */
	source?: number;
	title?: string;
	url?: string;
	/** Where in the doc it is cited: `Details ¶3`, `Verdict`. */
	where?: string;
}

/** One version of the same thing (Forward+ and Deferred, three HUD styles), compared side by side. */
export interface ExampleVariant {
	id: string;
	label: string;
	/** Its entry file; the example's when left out. */
	entry?: string;
	/** Params it starts from, over the example's defaults. */
	params?: Record<string, number | string | boolean>;
	note?: string;
}

export interface ExampleManifest {
	kind: ExampleKind;
	title: string;
	summary?: string;
	/** The file the viewer opens: a glTF/GLB/OBJ model, a `.frag`/`.glsl` shader, an `.html` page. */
	entry: string;
	/** How it is shown (`auto`, `three`, `web`, `files`, a mod's viewer `<mod>/<view>`); `auto` when left out. */
	viewer?: string;
	params: ExampleParam[];
	measurements: ExampleMeasurement[];
	measured?: ExampleMeasured;
	citations: ExampleCitation[];
	variants: ExampleVariant[];
}

/** A file of the bundle, with where the browser reads it (the API's file URL) or, in a fixture, its text. */
export interface ExampleFile {
	path: string;
	url?: string;
	size?: number;
	text?: string;
}

/** An example as the viewer is given it: the manifest, its files, and its row. */
export interface ExampleView {
	id: string;
	manifest: ExampleManifest;
	files: ExampleFile[];
	status?: "building" | "ready" | "failed";
	/** `agent · run #2306`, `Ada`. */
	madeBy?: string;
	/** The list's second line when it should say more than the kind: `Light probes` for one from the library. */
	note?: string;
	/** A small picture for the list. */
	thumb?: string;
}

export type ParseResult = { ok: true; manifest: ExampleManifest; warnings: string[] } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const scalar = (v: unknown): number | string | boolean | undefined => (typeof v === "boolean" || typeof v === "string" ? v : num(v));
const PARAM_TYPES: ReadonlySet<string> = new Set(["number", "color", "boolean", "select", "text"]);

function readParam(raw: unknown, i: number, warn: (w: string) => void): ExampleParam | null {
	if (!isObj(raw)) return warn(`params[${i}] is not an object`), null;
	const key = str(raw.key) ?? str(raw.name);
	if (!key) return warn(`params[${i}] has no key`), null;
	const type = str(raw.type);
	if (type && !PARAM_TYPES.has(type)) warn(`params.${key}: unknown type "${type}", read from its default`);
	const options = Array.isArray(raw.options)
		? raw.options.flatMap((o): (string | { value: string; label?: string })[] => (typeof o === "string" ? [o] : isObj(o) && str(o.value) ? [{ value: str(o.value)!, label: str(o.label) }] : []))
		: undefined;
	return {
		key,
		label: str(raw.label),
		type: type && PARAM_TYPES.has(type) ? (type as ParamType) : undefined,
		default: scalar(raw.default ?? raw.value),
		min: num(raw.min),
		max: num(raw.max),
		step: num(raw.step),
		unit: str(raw.unit),
		options: options?.length ? options : undefined,
		uniform: str(raw.uniform),
	};
}

function readMeasurement(raw: unknown): ExampleMeasurement | null {
	if (!isObj(raw)) return null;
	const label = str(raw.label) ?? str(raw.name);
	const value = typeof raw.value === "string" ? raw.value : num(raw.value);
	if (!label || value === undefined) return null;
	const better = raw.better === "lower" || raw.better === "higher" ? raw.better : undefined;
	return { label, value, unit: str(raw.unit), variant: str(raw.variant), better, pass: typeof raw.pass === "boolean" ? raw.pass : undefined };
}

function readCitation(raw: unknown): ExampleCitation | null {
	if (typeof raw === "number" && Number.isInteger(raw)) return { source: raw };
	if (!isObj(raw)) return null;
	const c: ExampleCitation = { source: num(raw.source ?? raw.n), title: str(raw.title), url: str(raw.url), where: str(raw.where) };
	return c.source !== undefined || c.title || c.where ? c : null;
}

function readVariant(raw: unknown, i: number): ExampleVariant | null {
	if (!isObj(raw)) return null;
	const id = str(raw.id) ?? String.fromCharCode(97 + i);
	const params = isObj(raw.params) ? Object.fromEntries(Object.entries(raw.params).flatMap(([k, v]) => (scalar(v) === undefined ? [] : [[k, scalar(v)!]]))) : undefined;
	return { id, label: str(raw.label) ?? str(raw.title) ?? id.toUpperCase(), entry: str(raw.entry), params, note: str(raw.note) };
}

/** Params as a list, or as the contract's record by name (`{ lights: { value: 64, min: 1 } }`). */
const listOf = (v: unknown, key: "key" | "label"): unknown[] =>
	Array.isArray(v) ? v : isObj(v) ? Object.entries(v).map(([k, x]) => (isObj(x) ? { [key]: k, ...x } : { [key]: k, value: x })) : [];

/** The file it opens when the manifest names none: an `index.html`, a model, a fragment shader. */
export function guessEntry(paths: readonly string[]): string | undefined {
	const by = (role: FileRole) => paths.find((p) => fileRole(p) === role);
	return paths.find((p) => /(^|\/)index\.html?$/i.test(p)) ?? by("gltf") ?? by("obj") ?? by("model") ?? by("fragment") ?? by("shader") ?? by("html") ?? paths[0];
}

/**
 * `example.json` as the viewer reads it: what is missing is filled, what is broken is said in `warnings` and left out.
 * `paths` are the bundle's files, to find the entry when the manifest names none.
 */
export function parseManifest(raw: unknown, paths: readonly string[] = []): ParseResult {
	let value = raw;
	if (typeof raw === "string") {
		try {
			value = JSON.parse(raw);
		} catch (err) {
			return { ok: false, error: `example.json is not JSON: ${(err as Error).message}` };
		}
	}
	if (!isObj(value)) return { ok: false, error: "example.json is not an object" };
	const warnings: string[] = [];
	const warn = (w: string) => void warnings.push(w);
	const title = str(value.title);
	if (!title) return { ok: false, error: "example.json has no title" };
	const kind = str(value.kind) ?? "other";
	const variants = Array.isArray(value.variants) ? value.variants.map(readVariant).filter((v): v is ExampleVariant => !!v) : [];
	const entry = str(value.entry) ?? variants.find((v) => v.entry)?.entry ?? guessEntry(paths.filter((p) => p !== "example.json"));
	if (!entry) return { ok: false, error: "example.json names no entry file" };
	const ids = new Set<string>();
	for (const v of variants) {
		if (ids.has(v.id)) warn(`variant "${v.id}" is listed twice`);
		ids.add(v.id);
	}
	const params = listOf(value.params, "key")
		.map((p, i) => readParam(p, i, warn))
		.filter((p): p is ExampleParam => !!p);
	const measurements = (Array.isArray(value.measurements) ? value.measurements : listOf(value.measurements, "label").map((x) => ({ ...(x as object), label: labelOf((x as { label: string }).label) })))
		.map(readMeasurement)
		.filter((m): m is ExampleMeasurement => !!m);
	const citations = Array.isArray(value.citations) ? value.citations.map(readCitation).filter((c): c is ExampleCitation => !!c) : [];
	const m = isObj(value.measured) ? { device: str(value.measured.device), run: str(value.measured.run), at: str(value.measured.at) } : undefined;
	return {
		ok: true,
		warnings,
		manifest: { kind, title, summary: str(value.summary), entry, ...(str(value.viewer) ? { viewer: str(value.viewer) } : {}), params, measurements, measured: m, citations, variants: variants.filter((v, i) => variants.findIndex((w) => w.id === v.id) === i) },
	};
}

const madeByLine = (m: ContractManifest["madeBy"], fallback: string | null): string | undefined =>
	[m?.agent, m?.item ? `made by ${m.item}` : undefined, m?.run ? `run ${m.run}` : undefined].filter(Boolean).join(" · ") || fallback || undefined;

/** The API's `GET /research/examples/{id}` answer as the viewer's example, or why it cannot be shown. */
export function exampleFromDetail(d: ResearchExampleDetail): { ok: true; example: ExampleView; warnings: string[] } | { ok: false; error: string } {
	if (!d.manifest) return { ok: false, error: d.status === "building" ? "The example is still being built." : "Its example.json could not be read (the runner may be offline)." };
	const parsed = parseManifest(d.manifest, d.files.map((f) => f.path));
	if (!parsed.ok) return parsed;
	return {
		ok: true,
		warnings: parsed.warnings,
		example: { id: d.id, manifest: parsed.manifest, files: d.files.filter((f) => f.path !== "example.json"), status: d.status, madeBy: madeByLine(d.manifest.madeBy, d.madeBy) },
	};
}

/** Whether the three.js viewport opens it. */
export const isThreeKind = (kind: string): boolean => THREE_KINDS.has(kind);

const KIND_LABEL: Record<KnownExampleKind, string> = { scene: "Scene", model: "Model", animation: "Animation", material: "Material", shader: "Shader", web: "Web", test: "Test", other: "Other" };
export const kindLabel = (kind: string): string => KIND_LABEL[kind as KnownExampleKind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);

const KIND_ICON: Record<KnownExampleKind, IconName> = { scene: "box", model: "boxes", animation: "film", material: "palette", shader: "code", web: "globe", test: "flask-conical", other: "file" };
export const kindIcon = (kind: string): IconName => KIND_ICON[kind as KnownExampleKind] ?? "file";

/** What the viewport does with a file, by its name. */
export type FileRole = "gltf" | "obj" | "model" | "vertex" | "fragment" | "shader" | "html" | "css" | "script" | "image" | "other";

/** The model files the viewport reads besides glTF and OBJ, each with its own three.js loader (loaded when needed). */
export const MESH_FORMATS = ["stl", "ply", "fbx", "dae", "3mf", "pcd"] as const;
export type MeshFormat = (typeof MESH_FORMATS)[number];
const MESH_EXT: ReadonlySet<string> = new Set(MESH_FORMATS);

/** A model file's format for its loader: `stl`, `ply`, …; null for anything else (glTF and OBJ have their own roles). */
export function meshFormat(path: string): MeshFormat | null {
	const ext = path.toLowerCase().split(".").pop() ?? "";
	return path.includes(".") && MESH_EXT.has(ext) ? (ext as MeshFormat) : null;
}

export function fileRole(path: string): FileRole {
	const name = path.toLowerCase();
	if (/\.(gltf|glb)$/.test(name)) return "gltf";
	if (name.endsWith(".obj")) return "obj";
	if (meshFormat(name)) return "model";
	if (/\.vert(\.glsl)?$|\.vs\.glsl$|[._-]vert(ex)?\.glsl$/.test(name)) return "vertex";
	if (/\.frag(\.glsl)?$|\.fs\.glsl$|[._-]frag(ment)?\.glsl$/.test(name)) return "fragment";
	if (/\.(glsl|wgsl)$/.test(name)) return "shader";
	if (/\.html?$/.test(name)) return "html";
	if (name.endsWith(".css")) return "css";
	if (/\.(m?js|ts)$/.test(name)) return "script";
	if (/\.(png|jpe?g|webp|gif|svg|ktx2|hdr)$/.test(name)) return "image";
	return "other";
}

/** The variants compared: the manifest's, or the example itself as the one. */
export function variantsOf(m: ExampleManifest): ExampleVariant[] {
	return m.variants.length ? m.variants : [{ id: "main", label: m.title, entry: m.entry }];
}

/** A variant's entry file. */
export const entryOf = (m: ExampleManifest, v: ExampleVariant | undefined): string => v?.entry ?? m.entry;

/** The numbers measured for one variant (or for the whole example, with no variant). */
export const measurementsFor = (m: ExampleManifest, variant: string | null): ExampleMeasurement[] => m.measurements.filter((x) => (x.variant ?? null) === variant);

/** `11.2 ms`, `9.4 : 1`, `4×`. */
export function formatMeasurement(x: Pick<ExampleMeasurement, "value" | "unit">): string {
	const value = typeof x.value === "number" ? String(Math.round(x.value * 100) / 100) : x.value;
	if (!x.unit) return value;
	return /^[×x%]$/.test(x.unit) ? `${value}${x.unit}` : `${value} ${x.unit}`;
}

/** The list's second line: `Scene · ready`, `Web · 3 variants`, `Shader · Light probes`. */
export function listLine(e: ExampleView): string {
	const kind = kindLabel(e.manifest.kind);
	if (e.note) return `${kind} · ${e.note}`;
	if (e.manifest.variants.length > 1) return `${kind} · ${e.manifest.variants.length} variants`;
	return `${kind} · ${e.status ?? "ready"}`;
}

/** Bundle files keyed by path, as text when there is some: what `inlineFrameFile` reads. */
export const textsByPath = (files: readonly ExampleFile[], texts: Readonly<Record<string, string>>): Record<string, string> =>
	Object.fromEntries(files.flatMap((f) => (f.text !== undefined ? [[f.path, f.text]] : texts[f.path] !== undefined ? [[f.path, texts[f.path]!]] : [])));
