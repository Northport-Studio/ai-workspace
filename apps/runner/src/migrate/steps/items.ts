/**
 * Layout v2, step 4 (DM21): each container named in `items` becomes an item bundle. Its own files (spec.md, canvas/,
 * .yard/, report, screenshots, sources, attachments, … and its own `.git`, kept) move from `<slug>/` to
 * `.yard/items/<KEY-n>.item/`; a closed one's `.archived/<slug>/` to `.yard/archive/items/<KEY-n>.item/`. Each bundle
 * gets `item.md` (its page, when it has none) and `.meta/item.json`; `.yard/items/index.json` says which slug is which
 * bundle, and `containerDir`/`archivedDir` follow it from then on.
 *
 * The container's checkouts are left to the next step (`worktrees.ts`, DM22), which moves them out of `<slug>/`.
 * Moves are renames: a rollback renames them back.
 */
import { isValidContainerSlug } from "@yard/shared";
import { ARCHIVED_DIR, ARCHIVED_ITEMS_DIR, ITEMS_DIR, ITEMS_INDEX, itemBundlePath, META_DIR_NAME } from "../../fs/layout.ts";
import { safeList, safeReadText } from "../../fs/safe.ts";
import { entryKind } from "../backup.ts";
import type { MigrationOp } from "../index.ts";
import type { StepPlan } from "./runtime.ts";

export interface ItemSpec {
	slug: string;
	key: string;
	n: number;
	title?: string;
}

export const itemMetaText = (item: ItemSpec) => `${JSON.stringify({ schema: "yard/item@1", key: item.key, n: item.n, slug: item.slug, title: item.title ?? null }, null, 2)}\n`;
export const itemPageText = (item: ItemSpec) => `# ${item.title?.trim() || item.slug}\n\n${item.key}-${item.n}. The plan is in [spec.md](spec.md).\n`;

/** A checkout of the container (a worktree or a clone has `.git`) or a direct-mode link: it stays for DM22. */
function isCheckout(home: string, rel: string, kind: ReturnType<typeof entryKind>): boolean {
	return kind === "link" || (kind === "dir" && entryKind(home, `${rel}/.git`) !== null);
}

export function planItems(home: string, items: readonly ItemSpec[]): StepPlan & { index: Record<string, string>; created: Set<string> } {
	const ops: MigrationOp[] = [];
	const index: Record<string, string> = {};
	/** Live bundles this plan makes (they exist only once it runs). */
	const created = new Set<string>();
	try {
		Object.assign(index, (JSON.parse(safeReadText(home, ITEMS_INDEX) ?? "{}") as { items?: Record<string, string> }).items ?? {});
	} catch {
		// A broken index is replaced; the framework backs it up first.
	}
	if (!items.length) return { ops, backup: [], index, created };
	const taken = new Set(Object.values(index));
	for (const item of items) {
		if (!isValidContainerSlug(item.slug) || index[item.slug]) continue;
		const bundle = itemBundlePath(item.key, item.n);
		const name = bundle.slice(ITEMS_DIR.length + 1);
		if (taken.has(name)) continue;
		const live = entryKind(home, item.slug) === "dir" && entryKind(home, `${item.slug}/.git`) === "dir";
		const archived = entryKind(home, `${ARCHIVED_DIR}/${item.slug}`) === "dir";
		if (!live && !archived) continue;
		const target = live ? bundle : `${ARCHIVED_ITEMS_DIR}/${name}`;
		if (entryKind(home, target) !== null) continue;
		if (live) {
			for (const entry of safeList(home, item.slug).sort()) {
				const rel = `${item.slug}/${entry}`;
				if (isCheckout(home, rel, entryKind(home, rel))) continue;
				ops.push({ op: "move", from: rel, to: `${target}/${entry}` });
			}
		} else {
			// Closed: its worktrees went when it closed, so the whole directory moves.
			ops.push({ op: "move", from: `${ARCHIVED_DIR}/${item.slug}`, to: target });
		}
		const hasPage = entryKind(home, `${live ? item.slug : `${ARCHIVED_DIR}/${item.slug}`}/item.md`) !== null;
		if (!hasPage) ops.push({ op: "write", path: `${target}/item.md`, data: itemPageText(item) });
		ops.push({ op: "write", path: `${target}/${META_DIR_NAME}/item.json`, data: itemMetaText(item) });
		index[item.slug] = name;
		taken.add(name);
		if (live) created.add(name);
	}
	if (!ops.length) return { ops, backup: [], index, created };
	ops.push({ op: "write", path: ITEMS_INDEX, data: `${JSON.stringify({ v: 1, items: index }, null, 2)}\n` });
	return { ops, backup: [], index, created };
}
