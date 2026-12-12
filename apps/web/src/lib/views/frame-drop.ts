// What a frame is handed back when it asks for things: picked in the context picker, or dropped on it from the app.
import type { FrameDrop } from "@yard/shared/view";
import { ITEM_DRAG_TYPE, readDrop } from "@yard/shared/ui/dnd/item.ts";
import { entityOfItem } from "@yard/shared/ui/dnd/entity.ts";
import { entityKey } from "@yard/shared/entity";

/** A thing a frame may attach: its entity key (`doc:…`, `repo:…`), its kind and the name to show. */
export interface Picked {
	ref: string;
	kind: string;
	label: string;
}

/** What a drop on a frame carried, read as a drop on the app is (`readDrop`): the things in it, once each. Bare text is none. */
export function droppedRefs(drop: FrameDrop): Picked[] {
	const parts: Record<string, string> = { [ITEM_DRAG_TYPE]: drop.items, "text/uri-list": drop.uris, "text/plain": drop.text };
	const data = { getData: (type: string) => parts[type] ?? "", files: [], types: Object.keys(parts).filter((type) => parts[type]) } as unknown as DataTransfer;
	const seen = new Set<string>();
	return readDrop(data).flatMap((item) => {
		const entity = item.type === "text" ? null : entityOfItem(item);
		if (!entity) return [];
		const ref = entityKey(entity);
		if (seen.has(ref)) return [];
		seen.add(ref);
		return [{ ref, kind: entity.kind, label: item.label }];
	});
}
