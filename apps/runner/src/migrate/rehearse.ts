/**
 * A rehearsal of the layout v2 move (DM24): the migration runs on a copy of the home's shape first, then is rolled
 * back there, and the copy must come back with every entry it had. Nothing in the home is written, so the workspace
 * need not be frozen. The API runs it before the real move and does not move a home whose rehearsal failed.
 *
 * The copy is a skeleton, made in the runner's own scratch directory: directories and small files as they are (the
 * docs step reads the docs index and the docs' links), big files empty (moves are renames, their bytes do not
 * matter), links as links to nothing, and of a checkout, the clones under `repos/`, a `.git` or a `node_modules`
 * only what the steps look at. A home with more than `MAX_ENTRIES` entries is not rehearsed (`skipped`).
 */
import { mkdirSync, readdirSync, rmSync, symlinkSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { forgetLayoutVersion, layoutVersion } from "../fs/layout.ts";
import { safeCopy, safeList, safeWrite } from "../fs/safe.ts";
import { entryKind } from "./backup.ts";
import type { ItemSpec } from "./steps/items.ts";
import { migrateProjectLayout, rollbackProjectLayout } from "./layout-v2.ts";

export const MAX_ENTRIES = 200_000;
/** Files up to this size are copied; bigger ones are left empty in the copy. */
const COPY_BYTES = 1024 * 1024;
/** Directories whose contents no step reads. */
const SHALLOW = new Set(["node_modules", ".venv", "__pycache__"]);

export interface RehearsalResult {
	ok: boolean;
	/** Entries in the copy. */
	entries: number;
	/** Moves the migration made on the copy. */
	moved: number;
	incremental: boolean;
	/** Entries the rollback did not bring back (at most 20). */
	missing: string[];
	skipped?: "too_big";
	error?: string;
}

class TooBig extends Error {}

/** Copies the home's shape to `copy` (made fresh); returns how many entries it holds. */
export function skeletonCopy(home: string, copy: string): number {
	rmSync(copy, { recursive: true, force: true });
	mkdirSync(copy, { recursive: true });
	let entries = 0;
	const walk = (rel: string, depth: number) => {
		for (const name of safeList(home, rel)) {
			if (++entries > MAX_ENTRIES) throw new TooBig();
			const from = rel ? `${rel}/${name}` : name;
			const kind = entryKind(home, from);
			const abs = join(copy, from);
			if (kind === "link") symlinkSync(".rehearsal-link", abs);
			else if (kind === "file") {
				if (!safeCopy(home, from, copy, from, COPY_BYTES)) safeWrite(copy, from, "");
			} else if (kind === "dir") {
				mkdirSync(abs);
				// The clones and git's own directories: their insides are never planned, only that they are there.
				if (from === "repos" || from === ".yard/repos" || SHALLOW.has(name)) continue;
				if (name === ".git") {
					if (entryKind(home, `${from}/info`) === "dir") mkdirSync(join(abs, "info"));
					continue;
				}
				// A checkout (below the home's top level, with a `.git` of its own): only its `.git` matters.
				const git = depth >= 1 ? entryKind(home, `${from}/.git`) : null;
				if (git === "file") safeWrite(copy, `${from}/.git`, "gitdir: /rehearsal\n");
				else if (git === "dir" && depth >= 1 && rel !== ".archived" && !isBundleParent(rel)) mkdirSync(join(abs, ".git"));
				else walk(from, depth + 1);
			}
		}
	};
	walk("", 0);
	return entries;
}

/** `.yard/items` and `.yard/archive/items` hold bundles, each with its own `.git` and files the steps read. */
const isBundleParent = (rel: string) => rel === ".yard/items" || rel === ".yard/archive/items";

function listTree(root: string): Map<string, "dir" | "file" | "link"> {
	const out = new Map<string, "dir" | "file" | "link">();
	const walk = (rel: string) => {
		let list: Dirent[];
		try {
			list = readdirSync(join(root, rel), { withFileTypes: true });
		} catch {
			return;
		}
		for (const d of list) {
			const p = rel ? `${rel}/${d.name}` : d.name;
			if (d.isSymbolicLink()) out.set(p, "link");
			else if (d.isDirectory()) {
				out.set(p, "dir");
				walk(p);
			} else out.set(p, "file");
		}
	};
	walk("");
	return out;
}

export function rehearseProjectLayout(spec: { home: string; scratch: string; workspaceId?: string; items?: readonly ItemSpec[] }): RehearsalResult {
	const copy = join(spec.scratch, "home");
	const backupDir = join(spec.scratch, "backup");
	try {
		let entries: number;
		try {
			entries = skeletonCopy(spec.home, copy);
		} catch (err) {
			if (err instanceof TooBig) return { ok: false, entries: MAX_ENTRIES, moved: 0, incremental: false, missing: [], skipped: "too_big" };
			throw err;
		}
		const before = listTree(copy);
		const result = migrateProjectLayout({ home: copy, backupDir, workspaceId: spec.workspaceId, items: spec.items });
		const moved = Object.keys(result.moved).length;
		if (layoutVersion(copy) !== 2) return { ok: false, entries, moved, incremental: result.incremental, missing: [], error: "the copy is not on layout 2 after the move" };
		// An incremental rehearsal rolls back the whole home, the earlier runs too: their backups are not in the copy.
		if (result.incremental) return { ok: true, entries, moved, incremental: true, missing: [] };
		rollbackProjectLayout({ home: copy, backupDir });
		const after = listTree(copy);
		const missing = [...before].filter(([p, kind]) => after.get(p) !== kind).map(([p]) => p);
		return { ok: missing.length === 0, entries, moved, incremental: false, missing: missing.slice(0, 20) };
	} catch (err) {
		return { ok: false, entries: 0, moved: 0, incremental: false, missing: [], error: err instanceof Error ? err.message.slice(0, 500) : String(err) };
	} finally {
		forgetLayoutVersion(copy);
		rmSync(spec.scratch, { recursive: true, force: true });
	}
}
