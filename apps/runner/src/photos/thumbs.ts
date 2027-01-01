/**
 * Thumbnails (plan A38): `vipsthumbnail` in the box makes a JPEG `size` pixels on its long side, kept by content in
 * `<runtime>/thumbs/<sha256>-<size>.jpg`, so a moved or renamed photo keeps its thumbnail. The photo is checked
 * through the jail first (a regular file of the project, not a link); the tool runs in the box, which sees only the
 * workspace's own files.
 */
import { safeReadCapped, safeWrite } from "../fs/safe.ts";
import { ensureDir, type Owner, removePath, statPath } from "../fs/ops.ts";
import { runtimeDir } from "../fs/layout.ts";
import { RpcError } from "../rpc.ts";
import { photoKindOf, sha256Under } from "./index.ts";

const THUMB_MAX_BYTES = 4 * 1024 * 1024;

export const thumbsDir = (home: string): string => `${runtimeDir(home)}/thumbs`;
export const thumbPath = (home: string, sha256: string, size: number): string => `${thumbsDir(home)}/${sha256}-${size}.jpg`;

/** The command: input and output are box paths; `strip` drops the metadata (GPS) from the thumbnail. */
export const vipsArgv = (input: string, output: string, size: number): string[] => ["vipsthumbnail", input, "--size", `${size}x${size}`, "-o", `${output}[Q=82,strip]`];

export interface ThumbDeps {
	/** Runs `argv` in the box; the exit code, or null when the tool is not there. */
	run: (argv: string[]) => Promise<number | null>;
	/** A path under the home as the box sees it. */
	boxPath: (rel: string) => string;
}

export async function thumbnail(home: string, owner: Owner, path: string, size: number, deps: ThumbDeps): Promise<{ content: string; mime: "image/jpeg"; cached: boolean }> {
	// Runtime state and bundles are not photos of the project (and the cache must never be a source).
	if (path === ".yard" || path.startsWith(".yard/")) throw new RpcError("not_found", "photo not found");
	if (photoKindOf(path) !== "photo") throw new RpcError("not_supported", "thumbnails are made of images only");
	const stat = statPath(home, path);
	if (!stat || stat.dir) throw new RpcError("not_found", "photo not found");
	const sha = sha256Under(home, path);
	const out = thumbPath(home, sha, size);
	if (statPath(home, out)) return { content: safeReadCapped(home, out, THUMB_MAX_BYTES).data.toString("base64"), mime: "image/jpeg", cached: true };
	ensureDir(home, thumbsDir(home), owner);
	const tmp = `${thumbsDir(home)}/.yard-tmp-${sha}-${size}-${process.pid}.jpg`;
	const code = await deps.run(vipsArgv(deps.boxPath(path), deps.boxPath(tmp), size));
	if (code === null) throw new RpcError("tool_missing", "vipsthumbnail is not in this project's box");
	if (code !== 0 || !statPath(home, tmp)) {
		if (statPath(home, tmp)) removePath(home, tmp);
		throw new RpcError("thumb_failed", "the image could not be read");
	}
	const data = safeReadCapped(home, tmp, THUMB_MAX_BYTES).data;
	removePath(home, tmp);
	safeWrite(home, out, data);
	return { content: data.toString("base64"), mime: "image/jpeg", cached: false };
}
