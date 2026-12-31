/**
 * `objects.import` (wave 17, research examples): copies a folder of a project home into a bundle of a home on this
 * runner (`yard research example add --dir work/scene` → `.yard/research/examples/<slug>.yexample/`). The folder is a
 * box's, so nothing in it is trusted: every entry is looked at through its jailed parent, links are never followed
 * (skipped), `.git`/`node_modules`/`.meta` are left out, and the bundle's identity file is never overwritten (the API
 * wrote it). Reads and writes go through `fs/safe.ts` and `fs/ops.ts`.
 */
import { type Owner, writeFile } from "../fs/ops.ts";
import { safeList, safeReadCapped } from "../fs/safe.ts";
import { assertUnderRoot } from "../fs/jail.ts";
import { RpcError } from "../rpc.ts";
import { bundleFile, entryType, existingBundle } from "./validate.ts";

export const IMPORT_MAX_FILES = 2000;
export const IMPORT_MAX_FILE_BYTES = 64 * 1024 * 1024;
export const IMPORT_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const MAX_DEPTH = 16;
const LEFT_OUT = new Set([".git", "node_modules", ".meta", ".DS_Store"]);

export interface ImportResult {
	files: number;
	bytes: number;
	/** Entries left out (links, too large, over the caps), relative to the folder. */
	skipped: string[];
}

const PART = /^[^\0/\\]+$/;

export function importIntoBundle(home: string, fromHome: string, owner: Owner, p: { bundle: string; from: string }): ImportResult {
	const at = existingBundle(home, p.bundle);
	const from = p.from.replace(/^\/+|\/+$/g, "");
	if (!from || from.split("/").some((part) => part === "" || part === "." || part === ".." || !PART.test(part))) throw new RpcError("invalid_path", "not a folder of the project home");
	// Proves the folder inside its home (a symlinked parent that leaves it is refused).
	assertUnderRoot(fromHome, from);
	const type = entryType(fromHome, from);
	if (type === "link") throw new RpcError("invalid_path", "a link in place of a folder is not followed");
	if (type !== "dir") throw new RpcError("not_found", "no such folder");
	const out: ImportResult = { files: 0, bytes: 0, skipped: [] };
	const walk = (rel: string, depth: number) => {
		for (const name of safeList(fromHome, `${from}${rel ? `/${rel}` : ""}`).sort()) {
			const inside = rel ? `${rel}/${name}` : name;
			if (LEFT_OUT.has(name) || !PART.test(name) || name === "." || name === "..") continue;
			const src = `${from}/${inside}`;
			const kind = entryType(fromHome, src);
			if (kind === "link" || kind === null) {
				out.skipped.push(inside);
				continue;
			}
			if (kind === "dir") {
				if (depth >= MAX_DEPTH) out.skipped.push(`${inside}/`);
				else walk(inside, depth + 1);
				continue;
			}
			if (inside === at.def.identity || out.files >= IMPORT_MAX_FILES) {
				out.skipped.push(inside);
				continue;
			}
			let read: { data: Buffer; size: number };
			try {
				read = safeReadCapped(fromHome, src, IMPORT_MAX_FILE_BYTES);
			} catch {
				out.skipped.push(inside);
				continue;
			}
			if (read.size > IMPORT_MAX_FILE_BYTES || out.bytes + read.size > IMPORT_MAX_TOTAL_BYTES) {
				out.skipped.push(inside);
				continue;
			}
			let dest: string;
			try {
				dest = bundleFile(at, inside);
			} catch {
				out.skipped.push(inside);
				continue;
			}
			writeFile(home, dest, read.data.toString("base64"), "base64", owner);
			out.files++;
			out.bytes += read.size;
		}
	};
	walk("", 0);
	return out;
}
