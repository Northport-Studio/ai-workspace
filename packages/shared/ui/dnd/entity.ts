/**
 * A drag item as an `EntityRef` and back. The item stays the wire shape of a drag (`item.ts`); the entity is what
 * pins, chips, doc references and the chat context are made of (`src/entity`).
 */
import { isReferenceTarget, type Reference } from "../../src/doc/schema.ts";
import { entityOfFlat, flatOfEntity, referenceOfEntity, type EntityRef } from "../../src/entity/index.ts";
import { baseType, blockTypeOf, type DragItem } from "./item.ts";

/** What a repository ref carries on an item's `data`. */
export interface ItemRepoData {
	ref?: { type: "branch" | "pr" | "commit" | "issue"; name: string; number?: number };
	/** The repository's directory name, which doc references use. */
	slug?: string;
	lines?: { from: number; to?: number };
}

const REPO_ITEM_KINDS: Record<string, "branch" | "pr" | "commit" | "issue"> = { "repo-branch": "branch", "repo-pr": "pr", "repo-issue": "issue", "repo-commit": "commit" };

/** The entity an item stands for; null for what is not an object (text, an upload). */
export function entityOfItem(item: DragItem): EntityRef | null {
	const base = baseType(item.type);
	const data = (item.data ?? {}) as ItemRepoData;
	const refType = REPO_ITEM_KINDS[base];
	const flat = {
		kind: refType ? "repo" : base,
		id: refType ? (item.source.repoId ?? item.id) : item.id,
		label: item.label,
		sheetId: item.source.sheetId,
		blockType: blockTypeOf(item),
		repoId: item.source.repoId,
		path: item.source.path,
		ref: refType ? (data.ref ?? { type: refType, name: item.id }) : data.ref,
	};
	if (flat.sheetId === undefined) delete flat.sheetId;
	const entity = entityOfFlat(flat);
	if (entity && data.lines && entity.repo) entity.repo.lines = data.lines;
	if (entity && item.version) entity.version = item.version;
	const href = item.data?.href;
	if (entity && typeof href === "string") entity.href = href;
	return entity;
}

/** The drag item of an entity (`slug` is the repository's directory name, kept for doc references). */
export function itemOfEntity(entity: EntityRef, slug?: string): DragItem {
	const flat = flatOfEntity(entity);
	const type = entity.kind === "block" && entity.blockType ? `block:${entity.blockType}` : entity.kind;
	const data: ItemRepoData & Record<string, unknown> = {};
	if (entity.repo?.ref) data.ref = entity.repo.ref;
	if (entity.repo?.lines) data.lines = entity.repo.lines;
	if (slug) data.slug = slug;
	if (entity.href) data.href = entity.href;
	return {
		type,
		id: entity.id,
		label: entity.label ?? entity.id,
		source: {
			...(flat.sheetId !== undefined ? { sheetId: flat.sheetId } : {}),
			...(flat.repoId ? { repoId: flat.repoId } : {}),
			...(flat.path ? { path: flat.path } : {}),
		},
		...(entity.version ? { version: entity.version } : {}),
		...(Object.keys(data).length ? { data } : {}),
	};
}

/** The doc reference node attributes of an item, or null when a doc cannot point at it. */
export function docReferenceOfItem(item: DragItem, slugOf?: (repoId: string) => string | undefined): Reference | null {
	const entity = entityOfItem(item);
	if (!entity) return null;
	const slug = (item.data as ItemRepoData | undefined)?.slug;
	const ref = referenceOfEntity(entity, (repoId) => slugOf?.(repoId) ?? (repoId === entity.repo?.repoId ? slug : undefined));
	// What a doc cannot hold (an id that is not one, a repository with no directory name) is not a reference.
	return ref && isReferenceTarget(ref.kind, ref.target) ? ref : null;
}
