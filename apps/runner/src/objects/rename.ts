/**
 * Moving bundles (plan A3): rename (the folder's name; its identity, and so its object, stays), trash to `.yard/trash/`
 * (kept in history, swept never: the API's trash decides when it is gone) and restore. Moves go through the opened
 * parents (`movePath`), so a parent swapped for a link cannot move anything outside the home.
 */
import { BUNDLE_KINDS, bundlePathOf, isValidBundleStem, kindOfBundleName } from "@yard/shared/objects";
import type { BundleInfo } from "@yard/shared/protocol";
import { movePath, type Owner } from "../fs/ops.ts";
import { RpcError } from "../rpc.ts";
import { bundleInfo } from "./read.ts";
import { bundleOf, entryType, existingBundle, managedHere } from "./validate.ts";

export const TRASH_DIR = ".yard/trash";
const TRASHED = /^\.yard\/trash\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})-(\d{13})$/;

export function renameBundle(home: string, owner: Owner, bundlePath: string, stem: string): BundleInfo {
	const at = existingBundle(home, bundlePath);
	managedHere(at.kind);
	// An automation's folder name is its name in the index, its runs and its versions.
	if (at.kind === "flow") throw new RpcError("managed_elsewhere", "an automation keeps its folder's name");
	if (!isValidBundleStem(stem)) throw new RpcError("invalid_path", "not a bundle name");
	if (stem === at.stem) return bundleInfo(home, at);
	const to = bundleOf(home, bundlePathOf(at.kind, stem));
	if (at.path.slice(0, at.path.lastIndexOf("/")) !== BUNDLE_KINDS[at.kind].dir) throw new RpcError("managed_elsewhere", "this bundle lives inside another");
	if (entryType(home, to.path) !== null) throw new RpcError("exists", `${to.name} exists already`);
	movePath(home, at.path, to.path, owner);
	return bundleInfo(home, to);
}

export function trashBundle(home: string, owner: Owner, bundlePath: string, now = Date.now()): { trashed: string } {
	const at = existingBundle(home, bundlePath);
	// A doc is trashed through the doc store (`DocStore.trashDoc`), which moves its folder with this.
	if (at.kind !== "doc") managedHere(at.kind);
	let stamp = now;
	while (entryType(home, `${TRASH_DIR}/${at.name}-${stamp}`) !== null) stamp++;
	const trashed = `${TRASH_DIR}/${at.name}-${stamp}`;
	movePath(home, at.path, trashed, owner);
	return { trashed };
}

export function restoreBundle(home: string, owner: Owner, trashed: string): BundleInfo {
	const match = TRASHED.exec(trashed);
	const kind = match ? kindOfBundleName(match[1]!) : null;
	if (!match || !kind) throw new RpcError("invalid_path", "not a trashed bundle");
	if (kind !== "doc") managedHere(kind);
	const type = entryType(home, trashed);
	if (type === "link") throw new RpcError("invalid_path", "a link in place of a bundle is not followed");
	if (type !== "dir") throw new RpcError("not_found", "no such bundle in the trash");
	const to = bundleOf(home, `${BUNDLE_KINDS[kind].dir}/${match[1]}`);
	if (entryType(home, to.path) !== null) throw new RpcError("exists", `${to.name} exists again; rename it first`);
	movePath(home, trashed, to.path, owner);
	return bundleInfo(home, to);
}
