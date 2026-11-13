/** `pages.list` and `pages.read`: a project's pages and the files beside them, through the jail only. */
import { isPageAssetPath, isPagePath, PAGE_TITLE_BYTES, PAGES_DIR, pageTitle } from "@yard/shared";
import type { GitCommit, PageEntry } from "@yard/shared/protocol";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { safeReadCapped } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";
import { scanPages } from "./watcher.ts";

/** The largest page or asset served, as `fs.read`'s raw cap. */
export const PAGE_MAX_BYTES = 25 * 1024 * 1024;

/**
 * A file under `pages/`, read with `pages/` itself as the jail's root: a link planted there that points anywhere
 * outside `pages/` (the spec, a worktree's `.env`) is an escape and is refused. `pages/` being a link is refused too.
 */
function readUnderPages(root: string, path: string, maxBytes: number): { data: Buffer; size: number } | null {
	const pages = join(root, PAGES_DIR);
	try {
		if (!lstatSync(pages).isDirectory()) return null;
		return safeReadCapped(pages, path.slice(PAGES_DIR.length + 1), maxBytes);
	} catch {
		return null;
	}
}

type FolderHistory = (dir: string) => Promise<Map<string, { head: GitCommit; versions: number }>>;
type BlobAt = (ref: string, path: string, maxBytes: number) => Promise<{ data: Buffer; size: number } | null>;

/** Every page under `pages/` of a project directory, newest change first, with its title and versions. */
export async function listPages(root: string, history: FolderHistory): Promise<PageEntry[]> {
	const files = scanPages(root);
	const kept = await history(PAGES_DIR);
	const pages: PageEntry[] = [];
	for (const [path, sig] of files) {
		if (!isPagePath(path)) continue;
		const [size, mtime] = sig.split(":").map(Number) as [number, number];
		const read = readUnderPages(root, path, PAGE_TITLE_BYTES);
		if (!read) continue;
		const head = read.data.toString("utf8");
		const versions = kept.get(path);
		pages.push({ path, title: pageTitle(path, head), size, mtime: new Date(mtime).toISOString(), head: versions?.head ?? null, versions: versions?.versions ?? 0 });
	}
	return pages.sort((a, b) => b.mtime.localeCompare(a.mtime) || a.path.localeCompare(b.path));
}

/** A page or a file beside it, as on disk or at a commit (`ref`), base64. Anything outside `pages/` is refused. */
export async function pageResponse(root: string, path: string, blobAt: BlobAt | null, ref?: string): Promise<{ exists: boolean; content: string; size: number; truncated: boolean }> {
	if (!isPageAssetPath(path)) throw new RpcError("invalid_path", "only files under pages/ are served");
	const missing = { exists: false, content: "", size: 0, truncated: false };
	if (ref && blobAt) {
		const blob = await blobAt(ref, path, PAGE_MAX_BYTES);
		return blob ? { exists: true, content: blob.data.toString("base64"), size: blob.size, truncated: false } : missing;
	}
	const read = readUnderPages(root, path, PAGE_MAX_BYTES);
	if (!read) return missing;
	return { exists: true, content: read.data.toString("base64"), size: read.size, truncated: read.size > PAGE_MAX_BYTES };
}
