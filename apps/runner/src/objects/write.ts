/**
 * Writing bundles (plan A3): a Raw save of one file, checked against its schema before it is written, and a new bundle
 * of a kind made here. Writes go through `fs/ops.ts` (jailed, atomic, owned by the workspace user).
 */
import { ALBUM_SCHEMA, BUNDLE_KINDS, EXAMPLE_SCHEMA, type BundleKind, bundlePathOf, bundleStemFromTitle, isValidBundleStem, newAppBundle, type ObjectOrigin, PROTO_SCHEMA, validateObject } from "@yard/shared/objects";
import { type BundleInfo, OBJECT_FILE_MAX_BYTES } from "@yard/shared/protocol";
import { ensureDir, type Owner, statPath, writeFile } from "../fs/ops.ts";
import { safeRead } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";
import { bundleInfo } from "./read.ts";
import { bundleFile, bundleOf, entryType, existingBundle, isReadOnly, managedHere, parseByFormat, validateFile } from "./validate.ts";

export type WriteResult = { ok: true; size: number; mtimeMs: number } | { ok: false; reason: "invalid" | "conflict"; errors: { path: string; message: string }[]; mtimeMs: number | null };

/** The identity id a file had (a doc's `doc_…`): a Raw save may not change it, or the doc store would lose the folder. */
function identityId(home: string, rel: string, format: "json" | "yaml" | "markdown" | "text"): string | null {
	const raw = safeRead(home, rel, 1024 * 1024);
	if (raw === null) return null;
	const data = parseByFormat(format, raw.toString("utf8")) as { id?: unknown } | null;
	return data && typeof data === "object" && typeof data.id === "string" ? data.id : null;
}

/** A Raw save. */
export function writeBundleFile(home: string, owner: Owner, p: { bundle: string; path: string; content: string; encoding?: "utf8" | "base64"; baseMtimeMs?: number }): WriteResult {
	const at = existingBundle(home, p.bundle);
	const rel = bundleFile(at, p.path);
	if (isReadOnly(at, p.path)) throw new RpcError("read_only", `${p.path} mirrors the database and is written by Yard`);
	const encoding = p.encoding ?? "utf8";
	const bytes = Buffer.from(p.content, encoding);
	if (bytes.length > OBJECT_FILE_MAX_BYTES) throw new RpcError("too_large", "the file is larger than a Raw save takes");
	const before = statPath(home, rel);
	if (before?.dir) throw new RpcError("invalid_path", "that is a folder");
	if (p.baseMtimeMs !== undefined && before && Math.abs(before.mtimeMs - p.baseMtimeMs) > 1) return { ok: false, reason: "conflict", errors: [{ path: "", message: "the file changed since it was opened" }], mtimeMs: before.mtimeMs };
	const schema = at.def.files[p.path];
	if (schema) {
		const checked = validateFile(at, p.path, bytes.toString("utf8"));
		if (!checked.ok) return { ok: false, reason: "invalid", errors: checked.errors, mtimeMs: before?.mtimeMs ?? null };
		if (p.path === at.def.identity && before) {
			const was = identityId(home, rel, schema.format);
			const now = (checked.data as { id?: unknown } | null)?.id;
			if (was !== null && now !== was) return { ok: false, reason: "invalid", errors: [{ path: "id", message: "a bundle's id cannot be changed" }], mtimeMs: before.mtimeMs };
		}
	}
	const { size } = writeFile(home, rel, p.content, encoding, owner);
	return { ok: true, size, mtimeMs: statPath(home, rel)?.mtimeMs ?? Date.now() };
}

/** The identity file's content a new bundle starts with. */
function newIdentity(kind: BundleKind, stem: string, title: string, madeBy: ObjectOrigin | undefined, extra: Record<string, unknown>): { file: string; text: string } {
	const origin = madeBy ? { madeBy } : {};
	const def = BUNDLE_KINDS[kind];
	const fail = (errors: { path: string; message: string }[]) => new RpcError("invalid", errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)).join("; ").slice(0, 500));
	if (kind === "app") {
		let app;
		try {
			app = newAppBundle(stem, { title, ...origin, ...extra });
		} catch (err) {
			const issues = (err as { issues?: { path: PropertyKey[]; message: string }[] }).issues ?? [{ path: [], message: String(err) }];
			throw fail(issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })));
		}
		return { file: def.identity, text: Bun.YAML.stringify(app, null, 2) };
	}
	const data =
		kind === "proto"
			? { schema: PROTO_SCHEMA, title, rounds: [{ round: 1, tracks: [{ id: "screen", kind: "screen", name: "Screens", clips: [] }] }], ...origin, ...extra }
			: kind === "album"
				? { schema: ALBUM_SCHEMA, title, photos: [], order: "manual", ...origin, ...extra }
				: kind === "example"
					? { kind: "other", ...extra, schema: EXAMPLE_SCHEMA, title }
					: null;
	if (!data) throw new RpcError("managed_elsewhere", "made by its own view");
	const schema = def.files[def.identity]!.schema;
	const checked = validateObject(schema, data);
	if (!checked.ok) throw fail(checked.errors);
	return { file: def.identity, text: `${JSON.stringify(checked.data, null, 2)}\n` };
}

/** A new bundle: its folder and identity file, under a free name (`-2`, `-3`, … on a clash). */
export function createBundle(home: string, owner: Owner, p: { kind: BundleKind; title: string; stem?: string; madeBy?: ObjectOrigin; identity?: Record<string, unknown> }): BundleInfo {
	managedHere(p.kind);
	if (p.kind === "flow") throw new RpcError("managed_elsewhere", "an automation is made by its own view");
	const base = p.stem ?? bundleStemFromTitle(p.title).slice(0, p.kind === "app" ? 28 : 90).replace(/-+$/, "");
	if (!isValidBundleStem(base)) throw new RpcError("invalid_path", "not a bundle name");
	let stem = base;
	for (let n = 2; entryType(home, bundlePathOf(p.kind, stem)) !== null; n++) {
		if (n > 500) throw new RpcError("exists", "no free name");
		stem = `${base}-${n}`;
	}
	const { identity: _drop, ...rest } = p.identity ?? {};
	const { file, text } = newIdentity(p.kind, stem, p.title, p.madeBy, rest);
	const at = bundleOf(home, bundlePathOf(p.kind, stem));
	ensureDir(home, at.path, owner);
	writeFile(home, bundleFile(at, file), text, "utf8", owner);
	return bundleInfo(home, at);
}
