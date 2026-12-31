/**
 * Where a bundle is and what may be done to its files (plan A3). Every path an `objects.*` call names is checked here
 * before anything reads or writes it: the bundle path against the suffix registry (`@yard/shared/objects`), then the
 * path jail, and the bundle must be a real directory (a link standing in for one is refused, never followed). The file
 * operations themselves (`fs/ops.ts`, `fs/safe.ts`) prove every path again as they open it.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { BUNDLE_KINDS, BundleFilePath, type BundleKind, type BundleKindDef, parseBundlePath, validateBundleFile, type ValidationResult } from "@yard/shared/objects";
import { withEntryUnder } from "../fs/safe.ts";
import { layoutVersion, META_DIR_NAME, resolveBundle } from "../fs/layout.ts";
import { RpcError } from "../rpc.ts";

export interface BundleAt {
	kind: BundleKind;
	def: BundleKindDef;
	/** Relative to the home: `.yard/docs/plan.ydoc`. */
	path: string;
	name: string;
	stem: string;
}

/** Kinds made, renamed and trashed through `objects.*`. The others have their own store (see `protocol/objects.ts`). */
export const MANAGED_HERE: ReadonlySet<BundleKind> = new Set(["proto", "app", "album", "example"]);

export function managedHere(kind: BundleKind): void {
	if (!MANAGED_HERE.has(kind)) throw new RpcError("managed_elsewhere", `a ${BUNDLE_KINDS[kind].suffix} bundle is made, renamed and removed by its own view`);
}

/** Bundles are a layout v2 thing: a v1 home is moved first (`layout.migrate`). */
export function requireV2(home: string): void {
	if (layoutVersion(home) !== 2) throw new RpcError("layout_v1", "this project is still on the old folder layout; move it to layout v2 first");
}

/** Parses and jails a bundle path; does not look at the disk. */
export function bundleOf(home: string, bundlePath: string): BundleAt {
	const parsed = parseBundlePath(bundlePath);
	if (!parsed) throw new RpcError("invalid_path", "not a bundle path");
	resolveBundle(home, bundlePath);
	return { ...parsed, def: BUNDLE_KINDS[parsed.kind], path: bundlePath };
}

/** Whether something (of any type, a link included) has this name, looked at through its jailed parent. */
export function entryType(home: string, rel: string): "dir" | "file" | "link" | null {
	try {
		return withEntryUnder(home, rel, (parent, name) => {
			try {
				const stat = lstatSync(join(parent.path, name));
				return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : "file";
			} catch {
				return null;
			}
		});
	} catch (err) {
		if (err instanceof RpcError && err.code === "invalid_path") throw err;
		return null;
	}
}

/** A bundle that is there: a real directory. */
export function existingBundle(home: string, bundlePath: string): BundleAt {
	const at = bundleOf(home, bundlePath);
	const type = entryType(home, at.path);
	if (type === "link") throw new RpcError("invalid_path", "a link in place of a bundle is not followed");
	if (type !== "dir") throw new RpcError("not_found", "no such bundle");
	return at;
}

/** A file of a bundle, relative to the home. */
export function bundleFile(at: BundleAt, file: string): string {
	const parsed = BundleFilePath.safeParse(file);
	if (!parsed.success || file.split("/").some((part) => part === ".git")) throw new RpcError("invalid_path", "not a path inside the bundle");
	return `${at.path}/${file}`;
}

/**
 * A file Raw shows but never saves: `.meta/` mirrors the database (the meta writer owns it), except the identity file
 * of a doc or a canvas, which is the bundle's own; an item's `.meta/item.json` is a mirror too.
 */
export function isReadOnly(at: BundleAt, file: string): boolean {
	if (!file.startsWith(`${META_DIR_NAME}/`)) return false;
	return at.kind === "item" || file !== at.def.identity;
}

export const yamlParse = (text: string): unknown => Bun.YAML.parse(text);

/** A file's text checked against its schema (`@yard/shared/objects`), YAML parsed with Bun's parser. */
export const validateFile = (at: BundleAt, file: string, text: string): ValidationResult => validateBundleFile(at.kind, file, text, yamlParse);

/** Parses a bundle file's text by its format: JSON or YAML; null when it does not parse. */
export function parseByFormat(format: "json" | "yaml" | "markdown" | "text", text: string): unknown {
	try {
		if (format === "json") return JSON.parse(text);
		if (format === "yaml") return yamlParse(text);
	} catch {
		return null;
	}
	return text;
}
