/**
 * Bringing home what an agent wrote in its item's folder: an item's agent works in the item's own folder, so a bundle
 * it writes as `.yard/automations/<slug>.flow/` is in that folder, not in the project's `.yard/`, where the app looks.
 * Before a list is read, bundles of the kinds asked for are copied from every item's folder into the project home.
 *
 * A bundle is copied once per state: `.meta/landed.json` in the item's folder says where it went and what it looked
 * like (`stamp`), so an unchanged one that was deleted from the project stays deleted, and one the agent changed again
 * goes to the same place. A name another bundle has is never written over: the copy gets a free one (`-2`, `-3`, …).
 * `.meta/origin.json` in the copy says which item's folder it came from. Landing starts nothing: the API indexes an
 * automation found this way as a draft that is off.
 *
 * The folders are a box's, so nothing in them is trusted: reads and writes go through the jail, links are skipped.
 */
import { isValidContainerSlug } from "@yard/shared";
import { BUNDLE_KINDS, bundlePathOf, type BundleKind, kindOfBundleName, parseBundlePath } from "@yard/shared/objects";
import { bundleMetaPath, itemBundles, ITEMS_DIR } from "../fs/layout.ts";
import { ensureDir, listDir, type Owner, writeFile } from "../fs/ops.ts";
import { safeList, safeRead } from "../fs/safe.ts";
import { log } from "../log.ts";
import { IMPORT_MAX_FILES, importIntoBundle } from "./import.ts";
import { LANDED_KINDS, ORIGIN_FILE, originOf, readJsonFile } from "./origin.ts";
import { entryType } from "./validate.ts";

const LANDED = "landed.json";
const IDENTITY_MAX_BYTES = 1024 * 1024;
/** Bundles brought home per call; the rest come with the next. */
const MAX_PER_CALL = 200;


export interface Landed {
	kind: BundleKind;
	/** In the project home. */
	path: string;
	/** The item's folder name (its container slug). */
	from: string;
}


/** The item folders of a home, by slug: item bundles on layout v2, `<slug>/` on v1 (and for what has not moved yet). */
function itemFolders(home: string): { slug: string; dir: string }[] {
	const bundles = itemBundles(home);
	const out = Object.entries(bundles).map(([slug, name]) => ({ slug, dir: `${ITEMS_DIR}/${name}` }));
	for (const name of safeList(home, "")) if (isValidContainerSlug(name) && !(name in bundles)) out.push({ slug: name, dir: name });
	return out;
}

/** What a bundle's files look like: how many, how large in all and the newest change; `.meta/` is Yard's own. */
function stampOf(home: string, dir: string): string {
	const prefix = `${dir}/`;
	let files = 0;
	let bytes = 0;
	let newest = 0;
	for (const e of listDir(home, dir, { recursive: true, includeHidden: true }).entries) {
		if (e.dir || !e.path.startsWith(prefix) || e.path.startsWith(`${prefix}.meta/`) || files >= IMPORT_MAX_FILES) continue;
		files++;
		bytes += e.size;
		newest = Math.max(newest, Math.round(e.mtimeMs));
	}
	return `${files}:${bytes}:${newest}`;
}

/** Where the bundle goes: where it went before, its own name when that is free, else the next free one. */
function placeFor(home: string, kind: BundleKind, stem: string, src: string, before: unknown): string {
	if (typeof before === "string" && parseBundlePath(before)?.kind === kind && (entryType(home, before) === null || originOf(home, before)?.src === src)) return before;
	for (let n = 1; n <= 500; n++) {
		const path = bundlePathOf(kind, n === 1 ? stem : `${stem.slice(0, 60)}-${n}`);
		if (entryType(home, path) === null || originOf(home, path)?.src === src) return path;
	}
	throw new Error("no free name");
}


/** `keep`: stems of bundles never copied over (automations that are on); what changed lands once they are off. */
export function landBundles(home: string, owner: Owner, kinds: readonly BundleKind[] = LANDED_KINDS, keep: readonly string[] = []): Landed[] {
	const landed: Landed[] = [];
	const kept = new Set(keep);
	for (const { slug, dir } of itemFolders(home)) {
		for (const kind of kinds) {
			const def = BUNDLE_KINDS[kind];
			for (const name of safeList(home, `${dir}/${def.dir}`).sort()) {
				if (landed.length >= MAX_PER_CALL) return landed;
				const src = `${dir}/${def.dir}/${name}`;
				if (kindOfBundleName(name) !== kind || entryType(home, src) !== "dir") continue;
				try {
					const identity = safeRead(home, `${src}/${def.identity}`, IDENTITY_MAX_BYTES);
					// Its main file is written last, say: the next list finds it.
					if (!identity) continue;
					const stamp = stampOf(home, src);
					const before = readJsonFile(home, bundleMetaPath(src, LANDED));
					if (before?.stamp === stamp) continue;
					const stem = name.slice(0, -def.suffix.length);
					const to = placeFor(home, kind, stem, src, before?.to);
					if (kept.has(parseBundlePath(to)?.stem ?? "")) continue;
					ensureDir(home, to, owner);
					// Who it is from goes first: cut off half way, the next pass knows the copy as its own.
					writeFile(home, bundleMetaPath(to, ORIGIN_FILE), `${JSON.stringify({ from: slug, src }, null, 2)}\n`, "utf8", owner);
					writeFile(home, `${to}/${def.identity}`, identity.toString("base64"), "base64", owner);
					importIntoBundle(home, home, owner, { bundle: to, from: src });
					writeFile(home, bundleMetaPath(src, LANDED), `${JSON.stringify({ to, stamp }, null, 2)}\n`, "utf8", owner);
					landed.push({ kind, path: to, from: slug });
				} catch (err) {
					log.warn("bundle_landing_failed", { bundle: src, error: String(err) });
				}
			}
		}
	}
	return landed;
}
