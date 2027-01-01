/**
 * What the inspector tells of a file Yard writes itself (A9, hidden files shown): a file inside an object's bundle
 * that a schema checks (`.meta/item.json` against `yard/item@1`), and how a project keeps its objects on disk, for
 * anything under `.yard/`. Pure.
 */
import { BUNDLE_KINDS, type BundleKind, bundleFileSchema, parseBundlePath } from "@yard/shared/objects";

export interface MetaFile {
	kind: BundleKind;
	/** The bundle's path: `.yard/items/SHED-41.item`. */
	bundle: string;
	/** The file's path inside the bundle: `.meta/item.json`. */
	file: string;
	/** The schema its edits are checked against; null for a bundle file nothing checks. */
	schema: string | null;
	/** Inside the bundle's `.meta/`: Yard's own bookkeeping. */
	meta: boolean;
}

/** The bundle a path sits in and the file it is there; null outside every bundle. */
export function metaFileOf(path: string): MetaFile | null {
	const parts = path.split("/");
	// The deepest bundle wins: a canvas inside an item.
	for (let end = parts.length - 1; end >= 1; end--) {
		const bundle = parts.slice(0, end).join("/");
		const found = parseBundlePath(bundle);
		if (!found) continue;
		const file = parts.slice(end).join("/");
		const schema = bundleFileSchema(found.kind, file)?.schema ?? null;
		return { kind: found.kind, bundle, file, schema, meta: file.startsWith(".meta/") || schema !== null };
	}
	return null;
}

/** Whether a path is in the project's `.yard`, where the explainer shows. */
export const inYard = (path: string): boolean => path === ".yard" || path.startsWith(".yard/");

/** "How a project is stored": each level, what it holds. */
export function storageRows(project: string): { key: string; value: string }[] {
	const dirs = (["doc", "proto", "item", "flow"] as const).map((kind) => BUNDLE_KINDS[kind].dir.replace(/^\.yard\//, "")).join(", ");
	return [
		{ key: `${project}/`, value: "Your files, as they are on disk" },
		{ key: ".yard/", value: `Yard's objects, one folder each: ${dirs}` },
		{ key: "*.item/", value: "An object's bundle: its files, opened by its app" },
		{ key: ".meta/", value: "What Yard writes about it, checked on save" },
	];
}
