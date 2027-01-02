/** Reading bundles (plan A3): the list of a project's bundles, one bundle's files, one file. Nothing here writes. */
import { BUNDLE_KIND_LIST, BUNDLE_KINDS, type BundleKind, kindOfBundleName, ObjectOrigin, validateObject } from "@yard/shared/objects";
import type { BundleFileEntry, BundleInfo } from "@yard/shared/protocol";
import { OBJECT_FILE_MAX_BYTES, OBJECT_TREE_MAX_FILES } from "@yard/shared/protocol";
import { listDir, readFile, statPath } from "../fs/ops.ts";
import { safeList, safeRead } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";
import { LANDED_KINDS, originOf } from "./origin.ts";
import { type BundleAt, bundleFile, entryType, existingBundle, isReadOnly, parseByFormat } from "./validate.ts";

const IDENTITY_MAX_BYTES = 1024 * 1024;
const LIST_MAX = 2000;

/** What a bundle's identity file says about it; a missing or invalid one leaves it `broken`, named by its stem. */
export function bundleInfo(home: string, at: BundleAt): BundleInfo {
	const mtimeMs = statPath(home, at.path)?.mtimeMs ?? 0;
	const raw = safeRead(home, `${at.path}/${at.def.identity}`, IDENTITY_MAX_BYTES);
	const file = at.def.files[at.def.identity];
	const format = file?.format ?? (at.def.identity.endsWith(".json") ? "json" : at.def.identity.endsWith(".yaml") ? "yaml" : "text");
	const data = raw === null ? null : parseByFormat(format, raw.toString("utf8"));
	const checked = file && data !== null ? validateObject(file.schema, data) : null;
	const fields = (checked?.ok ? checked.data : data) as Record<string, unknown> | null;
	const obj = fields && typeof fields === "object" ? fields : {};
	const title = typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : typeof obj.name === "string" && obj.name ? obj.name : at.stem;
	const madeBy = ObjectOrigin.safeParse(obj.madeBy);
	const from = LANDED_KINDS.includes(at.kind) ? (originOf(home, at.path)?.slug ?? null) : null;
	const moved = obj.movedTo as { id?: unknown; projectId?: unknown } | undefined;
	const archived = obj.archived === true;
	return {
		kind: at.kind,
		path: at.path,
		name: at.name,
		stem: at.stem,
		title: title.slice(0, 200),
		madeBy: madeBy.success ? madeBy.data : null,
		id: typeof obj.id === "string" ? obj.id.slice(0, 64) : null,
		mtimeMs,
		broken: raw === null || data === null || (checked !== null && !checked.ok),
		...(from ? { from } : {}),
		archived,
		movedTo: archived && moved && typeof moved.id === "string" && typeof moved.projectId === "string" ? { id: moved.id.slice(0, 64), projectId: moved.projectId.slice(0, 64) } : null,
	};
}

/** The bundles in the home, of one kind or all, by kind then name. Links in a kind's folder are skipped. */
export function listBundles(home: string, kind?: BundleKind): { bundles: BundleInfo[]; truncated: boolean } {
	const bundles: BundleInfo[] = [];
	let truncated = false;
	for (const k of kind ? [kind] : BUNDLE_KIND_LIST) {
		const { dir } = BUNDLE_KINDS[k];
		for (const name of safeList(home, dir).sort()) {
			if (kindOfBundleName(name) !== k) continue;
			const path = `${dir}/${name}`;
			if (entryType(home, path) !== "dir") continue;
			if (bundles.length >= LIST_MAX) {
				truncated = true;
				break;
			}
			bundles.push(bundleInfo(home, existingBundle(home, path)));
		}
	}
	return { bundles, truncated };
}

/** A bundle and its files, paths relative to the bundle. */
export function bundleTree(home: string, bundlePath: string): { bundle: BundleInfo; files: BundleFileEntry[]; truncated: boolean } {
	const at = existingBundle(home, bundlePath);
	const listed = listDir(home, at.path, { recursive: true, includeHidden: true });
	const prefix = `${at.path}/`;
	const files = listed.entries
		.filter((e) => e.path.startsWith(prefix) && !e.name.startsWith(".yard-tmp-"))
		.slice(0, OBJECT_TREE_MAX_FILES)
		.map((e) => {
			const path = e.path.slice(prefix.length);
			return { path, dir: e.dir, size: e.size, mtimeMs: e.mtimeMs, schema: at.def.files[path]?.schema ?? null, readOnly: isReadOnly(at, path) };
		});
	return { bundle: bundleInfo(home, at), files, truncated: listed.truncated || listed.entries.length > OBJECT_TREE_MAX_FILES };
}

/** One file of a bundle. */
export function readBundleFile(home: string, bundlePath: string, file: string, maxBytes = OBJECT_FILE_MAX_BYTES) {
	const at = existingBundle(home, bundlePath);
	const rel = bundleFile(at, file);
	const stat = statPath(home, rel);
	if (!stat || stat.dir) throw new RpcError("not_found", "no such file in the bundle");
	const read = readFile(home, rel, maxBytes);
	return { ...read, mtimeMs: stat.mtimeMs, schema: at.def.files[file]?.schema ?? null };
}
