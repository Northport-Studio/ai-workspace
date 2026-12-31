/**
 * The bundle schemas by id (`yard/<kind>@n`), their JSON Schema for the Raw view and Monaco, and the one check every
 * writer of a bundle file runs: the runner before it saves a Raw edit, the web app before it offers Save.
 */
import { z } from "zod";
import { AlbumBundle } from "./album.ts";
import { ExampleManifest } from "../contract/research.ts";
import { AppBundle } from "./app.ts";
import { BUNDLE_KINDS, type BundleKind, type FileFormat, ItemBundleMeta } from "./bundle.ts";
import { CanvasBundleMeta } from "./canvas.ts";
import { DocBundleMeta } from "./doc.ts";
import { IntegrationBundle } from "./integration.ts";
import { PrototypeManifestV2, readProtoManifest } from "./proto.ts";

// biome-ignore lint/suspicious/noExplicitAny: schemas of every shape
const registry = new Map<string, z.ZodType<any>>([
	["yard/item@1", ItemBundleMeta],
	["yard/doc@1", DocBundleMeta],
	["yard/proto@2", PrototypeManifestV2],
	["yard/canvas@1", CanvasBundleMeta],
	["yard/app@1", AppBundle],
	["yard/album@1", AlbumBundle],
	["yard/example@1", ExampleManifest],
	["yard/integration@1", IntegrationBundle],
]);

/** Adds a schema another step owns (the automations step's `yard/flow@1`) and the bundle file it checks. */
export function registerObjectSchema(id: string, schema: z.ZodType, at?: { kind: BundleKind; file: string; format: FileFormat }): void {
	registry.set(id, schema);
	if (at) BUNDLE_KINDS[at.kind].files[at.file] = { schema: id, format: at.format };
}

export const objectSchemaIds = (): string[] => [...registry.keys()];
export const objectSchema = (id: string): z.ZodType | null => registry.get(id) ?? null;

/** The JSON Schema of `id` (what a valid file may contain, defaults optional), for Raw and Monaco. */
export function objectJsonSchema(id: string): Record<string, unknown> | null {
	const schema = registry.get(id);
	return schema ? (z.toJSONSchema(schema, { unrepresentable: "any", io: "input" }) as Record<string, unknown>) : null;
}

/** The schema and format of a file of a bundle (`app.yaml` of an `.app`), or null for a file nothing checks. */
export const bundleFileSchema = (kind: BundleKind, file: string): { schema: string; format: FileFormat } | null => BUNDLE_KINDS[kind].files[file] ?? null;

export interface ValidationIssue {
	path: string;
	message: string;
}
export const ValidationIssue = z.object({ path: z.string(), message: z.string() }).meta({ id: "BundleValidationIssue" });

export type ValidationResult = { ok: true; data: unknown } | { ok: false; errors: ValidationIssue[] };

const issues = (list: readonly z.core.$ZodIssue[]): ValidationIssue[] => list.slice(0, 50).map((i) => ({ path: i.path.map(String).join("."), message: i.message }));

/** Checks parsed data against schema `id`. A prototype manifest may be v1 (it is read as v2). */
export function validateObject(id: string, data: unknown): ValidationResult {
	if (id === "yard/proto@2") {
		const read = readProtoManifest(data);
		return read.ok ? { ok: true, data: read.manifest } : { ok: false, errors: [{ path: "", message: read.error }] };
	}
	const schema = registry.get(id);
	if (!schema) return { ok: false, errors: [{ path: "", message: `unknown schema ${id}` }] };
	const parsed = schema.safeParse(data);
	return parsed.success ? { ok: true, data: parsed.data } : { ok: false, errors: issues(parsed.error.issues) };
}

/** A text parser for a format: JSON is built in; YAML is the caller's (the runner passes `Bun.YAML.parse`). */
export type YamlParse = (text: string) => unknown;

/**
 * Checks the text of one file of a bundle before it is saved: a file with a schema must parse and match it; any other
 * file passes. `yaml` parses YAML files; without it they are not checked (the runner, which saves, always has it).
 */
export function validateBundleFile(kind: BundleKind, file: string, text: string, yaml?: YamlParse): ValidationResult {
	const at = bundleFileSchema(kind, file);
	if (!at) return { ok: true, data: null };
	let data: unknown;
	try {
		if (at.format === "json") data = JSON.parse(text);
		else if (at.format === "yaml") {
			if (!yaml) return { ok: true, data: null };
			data = yaml(text);
		} else return { ok: true, data: text };
	} catch (err) {
		return { ok: false, errors: [{ path: "", message: `${file} is not valid ${at.format.toUpperCase()}: ${err instanceof Error ? err.message.slice(0, 200) : "parse error"}` }] };
	}
	return validateObject(at.schema, data);
}
