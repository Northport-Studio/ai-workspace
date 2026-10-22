/**
 * What a dropped item becomes on each surface, asked of its kind (`becomes` in `src/entity/builtin.ts`). The item
 * is the wire shape of a drag; its entity is what the kind reads. A surface calls one of these and never switches
 * on an item's type itself.
 */
import type { CanvasBlockDraft, DocNodeContext, DocNodeDraft, FileEntryDraft } from "../../src/entity/becomes.ts";
import { kindOf } from "../../src/entity/index.ts";
import { entityOfItem, type ItemRepoData } from "./entity.ts";
import type { DragItem } from "./item.ts";

const becomesOf = (item: DragItem) => {
	const entity = entityOfItem(item);
	return entity ? { entity, becomes: kindOf(entity)?.becomes } : null;
};

/** The block an item becomes on a canvas; null when it becomes none (an upload, plain text: the canvas makes those). */
export function canvasBlockOf(item: DragItem): CanvasBlockDraft | null {
	const hit = becomesOf(item);
	return hit?.becomes?.canvasBlock?.(hit.entity) ?? null;
}

/** The node an item becomes in a doc kept in `context.sheetId`; a repository named by the item keeps its directory. */
export function docNodeOf(item: DragItem, context: DocNodeContext = {}): DocNodeDraft | null {
	const hit = becomesOf(item);
	if (!hit?.becomes?.docNode) return null;
	const slug = (item.data as ItemRepoData | undefined)?.slug;
	const repoId = hit.entity.repo?.repoId ?? (hit.entity.kind === "repo" ? hit.entity.id : undefined);
	const slugOf = (id: string) => context.slugOf?.(id) ?? (id === repoId ? slug : undefined);
	return hit.becomes.docNode(hit.entity, { ...context, slugOf });
}

/** The entry an item becomes among a project's, prototype's or investigation's files. */
export function fileEntryOf(item: DragItem): FileEntryDraft | null {
	const hit = becomesOf(item);
	return hit?.becomes?.file?.(hit.entity) ?? null;
}

/** The chip or mention an item becomes in a composer. */
export function chipOf(item: DragItem): { label: string; mention: string } | null {
	const hit = becomesOf(item);
	return hit?.becomes?.chip?.(hit.entity) ?? null;
}

/** What an item is called by its kind ("Doc", "Note"), for refusals. */
export const kindLabelOf = (item: DragItem): string | undefined => {
	const entity = entityOfItem(item);
	return entity ? kindOf(entity)?.label : undefined;
};
