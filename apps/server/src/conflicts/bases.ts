import { safeRead, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { digest } from "./reconcile.ts";

/**
 * What a project started from, so what it brings back can be merged with
 * what the workspace did meanwhile instead of written over it. Kept in the
 * project's directory (`.yard/bases/`, outside its history):
 *
 * - `blocks/<block id>`: a linked note's markdown, or the file of a linked
 *   image or file block, as it was when it was linked or last taken back;
 * - `origins.json` + `files/<key>`: files copied in from the workspace, with
 *   the workspace path each came from and its content then.
 */
const DIR = ".yard/bases";
const KEY = /^[A-Za-z0-9_-]{1,100}$/;
const MAX = 64 * 1024 * 1024;

type Chown = (abs: string) => void;

export function readBlockBase(dir: string, blockId: string): Buffer | null {
	return KEY.test(blockId) ? safeRead(dir, `${DIR}/blocks/${blockId}`, MAX) : null;
}

export function writeBlockBase(dir: string, blockId: string, data: Buffer | string, chown: Chown): void {
	if (!KEY.test(blockId)) return;
	chown(safeWrite(dir, `${DIR}/blocks/${blockId}`, data));
}

export interface Origin {
	/** Where it came from in the workspace. */
	path: string;
	key: string;
}

function origins(dir: string): Record<string, Origin> {
	try {
		const parsed = JSON.parse(safeReadText(dir, `${DIR}/origins.json`) ?? "{}") as Record<string, Origin>;
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
}

/** The workspace file a project file was copied from, and its content at the time. */
export function originOf(dir: string, path: string): { path: string; base: Buffer | null } | null {
	const origin = origins(dir)[path];
	if (!origin || typeof origin.path !== "string" || !KEY.test(origin.key ?? "")) return null;
	return { path: origin.path, base: safeRead(dir, `${DIR}/files/${origin.key}`, MAX) };
}

/** Remembers that `path` in the project came from `from` in the workspace, with this content. */
export function recordOrigin(dir: string, path: string, from: string, data: Buffer, chown: Chown): void {
	const all = origins(dir);
	const key = digest(path).slice(0, 24);
	chown(safeWrite(dir, `${DIR}/files/${key}`, data));
	all[path] = { path: from, key };
	chown(safeWrite(dir, `${DIR}/origins.json`, `${JSON.stringify(all, null, 2)}\n`));
}

/** The project's copy and the workspace file agree again (taken back, or settled): this is the new starting point. */
export function updateOriginBase(dir: string, path: string, data: Buffer, chown: Chown): void {
	const origin = origins(dir)[path];
	if (origin && KEY.test(origin.key)) chown(safeWrite(dir, `${DIR}/files/${origin.key}`, data));
}

export function forgetOrigin(dir: string, path: string, chown: Chown): void {
	const all = origins(dir);
	const origin = all[path];
	if (!origin) return;
	delete all[path];
	if (KEY.test(origin.key)) safeRemove(dir, `${DIR}/files/${origin.key}`);
	chown(safeWrite(dir, `${DIR}/origins.json`, `${JSON.stringify(all, null, 2)}\n`));
}
