/**
 * Photo edits (plan A41): crop, quarter turns and straighten, made by `vips` in the box. Quarter turns first
 * (`vips rot`), then straighten (`vips rotate`, which grows the canvas; the result is cut back to the largest upright
 * rectangle of the turned image's shape, centred), then the crop (fractions of what is left, `vips crop`). The photo is
 * checked through the jail first and every write goes through `safe.ts`; the tools see only the workspace's files.
 *
 * "copy" writes `<name>-edited.<ext>` beside the photo (`-edited-2`, … when that is taken). "replace" keeps the
 * original under `.yard/photos/originals/` before the photo is rewritten: an edit never loses the file it started from.
 */
import { safeCopy, safeReadCapped, safeWrite } from "../fs/safe.ts";
import { ensureDir, type Owner, removePath, statPath } from "../fs/ops.ts";
import { runtimeDir } from "../fs/layout.ts";
import { RpcError } from "../rpc.ts";
import { photoKindOf, sha256Under } from "./index.ts";

const EDIT_MAX_BYTES = 256 * 1024 * 1024;
/** What vips writes back in the same format. */
const WRITABLE = new Set(["jpg", "jpeg", "png", "webp", "tif", "tiff"]);
export const ORIGINALS_DIR = ".yard/photos/originals";

export interface EditParams {
	path: string;
	rotate: 0 | 90 | 180 | 270;
	straighten: number;
	crop: { x: number; y: number; w: number; h: number } | null;
	saveAs: "copy" | "replace";
}

export interface EditDeps {
	/** Runs `argv` in the box: its exit code and output, or null when the tool is not there. */
	run: (argv: string[]) => Promise<{ code: number; stdout: string } | null>;
	/** A path under the home as the box sees it. */
	boxPath: (rel: string) => string;
}

/** How much a W×H image turned by `deg` must shrink so an upright W×H rectangle fits inside it. */
export function straightenScale(w: number, h: number, deg: number): number {
	const t = (Math.abs(deg) * Math.PI) / 180;
	const c = Math.cos(t);
	const s = Math.sin(t);
	return Math.min(w / (w * c + h * s), h / (w * s + h * c));
}

/** The pixel rectangle to keep of the turned canvas (`cw`×`ch`), for an image of `w`×`h` before straightening. */
export function keepRect(w: number, h: number, cw: number, ch: number, straighten: number, crop: EditParams["crop"]): { left: number; top: number; width: number; height: number } {
	const s = straighten ? straightenScale(w, h, straighten) : 1;
	const aw = w * s;
	const ah = h * s;
	const ax = (cw - aw) / 2;
	const ay = (ch - ah) / 2;
	const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
	const left = Math.max(0, Math.round(ax + c.x * aw));
	const top = Math.max(0, Math.round(ay + c.y * ah));
	const width = Math.max(1, Math.min(cw - left, Math.round(Math.min(c.w, 1 - c.x) * aw)));
	const height = Math.max(1, Math.min(ch - top, Math.round(Math.min(c.h, 1 - c.y) * ah)));
	return { left, top, width, height };
}

/** `photos/site-1.jpg` → `photos/site-1-edited.jpg`, or the first `-edited-N` not taken. */
export function copyPathFor(path: string, taken: (rel: string) => boolean): string {
	const slash = path.lastIndexOf("/");
	const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
	const name = path.slice(slash + 1);
	const dot = name.lastIndexOf(".");
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : "";
	for (let n = 1; n < 1000; n++) {
		const rel = `${dir}${stem}-edited${n === 1 ? "" : `-${n}`}${ext}`;
		if (!taken(rel)) return rel;
	}
	throw new RpcError("conflict", "too many edited copies of this photo");
}

const extOf = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();

export async function editPhoto(home: string, owner: Owner, p: EditParams, deps: EditDeps): Promise<{ path: string; sha256: string; size: number; width: number | null; height: number | null; original: string | null }> {
	const path = p.path;
	if (path === ".yard" || path.startsWith(".yard/")) throw new RpcError("not_found", "photo not found");
	if (photoKindOf(path) !== "photo") throw new RpcError("not_supported", "only images can be edited");
	const ext = extOf(path);
	if (!WRITABLE.has(ext)) throw new RpcError("not_supported", `.${ext} images cannot be written back: save a JPEG or PNG copy instead`);
	const stat = statPath(home, path);
	if (!stat || stat.dir) throw new RpcError("not_found", "photo not found");

	const work = `${runtimeDir(home)}/photo-edits`;
	ensureDir(home, work, owner);
	const tag = `${process.pid}-${Date.now().toString(36)}`;
	const tmp = (name: string) => `${work}/.yard-tmp-${tag}-${name}`;
	const made: string[] = [];
	const vips = async (argv: string[]) => {
		const res = await deps.run(argv);
		if (res === null) throw new RpcError("tool_missing", "vips is not in this project's box");
		if (res.code !== 0) throw new RpcError("edit_failed", "the image could not be edited");
		return res.stdout;
	};
	const dims = async (rel: string) => {
		const w = Number((await vips(["vipsheader", "-f", "width", deps.boxPath(rel)])).trim());
		const h = Number((await vips(["vipsheader", "-f", "height", deps.boxPath(rel)])).trim());
		if (!(w > 0 && h > 0)) throw new RpcError("edit_failed", "the image's size could not be read");
		return { w, h };
	};

	try {
		let cur = path;
		if (p.rotate) {
			const next = tmp("rot.v");
			made.push(next);
			await vips(["vips", "rot", deps.boxPath(cur), deps.boxPath(next), `d${p.rotate}`]);
			cur = next;
		}
		const before = await dims(cur);
		let canvas = before;
		if (p.straighten) {
			const next = tmp("straight.v");
			made.push(next);
			await vips(["vips", "rotate", deps.boxPath(cur), deps.boxPath(next), String(p.straighten)]);
			cur = next;
			canvas = await dims(cur);
		}
		const rect = keepRect(before.w, before.h, canvas.w, canvas.h, p.straighten, p.crop);
		const out = tmp(`out.${ext}`);
		made.push(out);
		const target = `${deps.boxPath(out)}${ext === "jpg" || ext === "jpeg" ? "[Q=92]" : ""}`;
		await vips(["vips", "crop", deps.boxPath(cur), target, String(rect.left), String(rect.top), String(rect.width), String(rect.height)]);
		if (!statPath(home, out)) throw new RpcError("edit_failed", "the edited image was not written");
		const data = safeReadCapped(home, out, EDIT_MAX_BYTES).data;

		let written = path;
		let original: string | null = null;
		if (p.saveAs === "copy") {
			written = copyPathFor(path, (rel) => statPath(home, rel) !== null);
		} else {
			const name = path.slice(path.lastIndexOf("/") + 1);
			original = `${ORIGINALS_DIR}/${sha256Under(home, path).slice(0, 12)}-${name}`;
			ensureDir(home, ORIGINALS_DIR, owner);
			if (!statPath(home, original) && !safeCopy(home, path, home, original, EDIT_MAX_BYTES)) throw new RpcError("edit_failed", "the original could not be kept, so it was not replaced");
		}
		safeWrite(home, written, data);
		return { path: written, sha256: sha256Under(home, written), size: data.length, width: rect.width, height: rect.height, original };
	} finally {
		for (const rel of made) if (statPath(home, rel)) removePath(home, rel);
	}
}
