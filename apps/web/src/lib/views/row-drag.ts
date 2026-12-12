// A mod view's list row dragged out of a sidebar peek: the entity it shows, as the app's one drag payload, so a ticket,
// a chat or a project takes it the way it takes a sidebar row.
import { setItemDrag, type DragItem } from "@yard/shared/ui/dnd/item.ts";

interface EntityRow {
	id: string;
	kind: string;
	components: Record<string, { data?: unknown } | undefined>;
}

const isEntityRow = (row: unknown): row is EntityRow => !!row && typeof row === "object" && typeof (row as EntityRow).id === "string" && (row as EntityRow).id.includes(":") && typeof (row as EntityRow).components === "object";

/** The drag item of a row that is an entity (`task:…`, `feedback:…`), by its key; null for anything else. */
export function rowDragItem(row: unknown): DragItem | null {
	if (!isEntityRow(row)) return null;
	const title = (row.components.Title?.data as { text?: unknown } | undefined)?.text;
	const href = (row.components.Preview?.data as { href?: unknown } | undefined)?.href;
	return { type: "entity", id: row.id, label: typeof title === "string" && title.trim() ? title : row.id, source: {}, ...(typeof href === "string" ? { data: { href } } : {}) };
}

/** Puts a row on a drag; a row that is no entity drags nothing. */
export function dragRow(row: unknown, data: DataTransfer | null): void {
	const item = rowDragItem(row);
	if (item) setItemDrag(data, item);
}

/** Where a row opens: its `Preview.href` (`/c/…`, `/feedback?entry=…`), or null. */
export function rowHref(row: unknown): string | null {
	if (typeof row === "object" && row && "href" in row && typeof row.href === "string") return row.href;
	if (!isEntityRow(row)) return null;
	const href = (row.components.Preview?.data as { href?: unknown } | undefined)?.href;
	return typeof href === "string" ? href : null;
}
