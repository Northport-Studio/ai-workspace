/**
 * The one drag payload of the workspace. Every drag source (a sidebar row, a Files row, a chat tab, a block) hands
 * over `DragItem`s with `setItemDrag`; every drop target reads them with `readDrop`, which also turns files from
 * the OS, addresses and plain text into the same shape. What happens on a drop is decided by
 * the item and the target (see `registry.ts`), never by a MIME type.
 */

/** The one drag type: a JSON list of `DragItem`. Lower case, as browsers fold types. */
export const ITEM_DRAG_TYPE = "application/x-yard-item";

/**
 * Open string: `doc`, `prototype`, `project`, `research`, `canvas`, `monitor`, `repo`, `chat`, `file`,
 * `image`, `text`, `url`, or `block:<blockType>` for a block of a canvas.
 */
export type ItemType = string;

/** Where an item lives, so a copy can remember its origin. */
export interface ItemSource {
	sheetId?: string | null;
	/** A workspace file's path. */
	path?: string;
	repoId?: string;
	containerId?: string | null;
}

export interface DragItem {
	type: ItemType;
	id: string;
	label: string;
	source: ItemSource;
	/** A content hash or revision of the original, for "changed elsewhere". */
	version?: string;
	/** Type specific extras that survive the JSON: a file row's root, a url, a block's own type. */
	data?: Record<string, unknown>;
	/** Runtime only, never serialised: the file of an upload from the OS. */
	file?: File;
}

/** `block:note` → `block`; `doc` → `doc`. */
export const baseType = (type: ItemType): string => (type.includes(":") ? type.slice(0, type.indexOf(":")) : type);
/** The block type of a `block:<blockType>` item. */
export const blockTypeOf = (item: Pick<DragItem, "type">): string | undefined => (item.type.startsWith("block:") ? item.type.slice(6) : undefined);
export const itemKey = (item: Pick<DragItem, "type" | "id">): string => `${item.type}:${item.id}`;

/** Puts items on a drag (a row's `ondragstart`), with their labels as plain text for targets outside the app. */
export function setItemDrag(data: DataTransfer | null, items: DragItem | readonly DragItem[]): void {
	if (!data) return;
	const list = (Array.isArray(items) ? items : [items]) as readonly DragItem[];
	if (!list.length) return;
	data.setData(ITEM_DRAG_TYPE, JSON.stringify(list.map(({ file: _file, ...item }) => item)));
	data.setData("text/plain", list.map((item) => item.label).join("\n"));
	data.effectAllowed = "copyLink";
}

const isItem = (value: unknown): value is DragItem => !!value && typeof value === "object" && typeof (value as DragItem).type === "string" && typeof (value as DragItem).id === "string";

function parse(raw: string | undefined): unknown {
	if (!raw) return undefined;
	try {
		return JSON.parse(raw);
	} catch {
		return undefined;
	}
}

/** The `WorkRef` fields of an item (`refFieldsOfItem`). */
interface RefFields {
	kind?: string;
	id?: string;
	label?: string;
	sheetId?: string | null;
	blockType?: string;
	repoId?: string;
	path?: string;
}

/** An item as the `WorkRef` fields the composer's chips use. */
export function refFieldsOfItem(item: DragItem): RefFields {
	const kind = baseType(item.type);
	return {
		kind,
		id: item.id,
		label: item.label,
		...(item.source.sheetId !== undefined ? { sheetId: item.source.sheetId } : {}),
		...(blockTypeOf(item) ? { blockType: blockTypeOf(item) } : {}),
		...(item.source.repoId ? { repoId: item.source.repoId } : {}),
		...(item.source.path ? { path: item.source.path } : {}),
	};
}

const URL_LINE = /^https?:\/\/\S+$/i;

/**
 * What a drop (or a paste: `ClipboardEvent.clipboardData` is a `DataTransfer`) carries, as items. The app's own
 * payload comes first; OS files, web addresses and plain text follow, so a target never reads a
 * MIME type itself. Only readable in a `drop`/`paste`: during a drag the browser hides the data (use `dragCarries`).
 */
export function readDrop(data: DataTransfer | null | undefined): DragItem[] {
	if (!data) return [];
	const own = parse(data.getData(ITEM_DRAG_TYPE));
	if (Array.isArray(own)) {
		const items = own.filter(isItem).map((item) => ({ ...item, label: String(item.label ?? "Untitled"), source: item.source ?? {} }));
		if (items.length) return items;
	}
	const files = [...(data.files ?? [])];
	if (files.length) return files.map((file) => ({ type: file.type.startsWith("image/") ? "image" : "file", id: file.name, label: file.name, source: {}, file }));
	const lines = (data.getData("text/uri-list") || "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("#") && URL_LINE.test(line));
	if (lines.length) return lines.map((url) => ({ type: "url", id: url, label: url, source: {}, data: { url } }));
	const text = data.getData("text/plain");
	if (text?.trim()) {
		const trimmed = text.trim();
		if (URL_LINE.test(trimmed)) return [{ type: "url", id: trimmed, label: trimmed, source: {}, data: { url: trimmed } }];
		return [{ type: "text", id: "text", label: trimmed.length > 60 ? `${trimmed.slice(0, 57)}…` : trimmed, source: {}, data: { text } }];
	}
	return [];
}

/** What a drag in flight can be, from its `types` alone (the data itself is hidden until the drop). */
export interface DragKinds {
	/** Carries app items. */
	items: boolean;
	/** Carries files from the OS. */
	files: boolean;
	/** Carries a web address. */
	url: boolean;
	/** Carries only text. */
	text: boolean;
}

export function dragKinds(types: readonly string[] | undefined): DragKinds {
	const list = types ?? [];
	const items = list.includes(ITEM_DRAG_TYPE);
	const files = list.includes("Files");
	const url = list.includes("text/uri-list");
	return { items, files, url, text: !items && !files && !url && list.includes("text/plain") };
}

/** Whether a drag in flight carries anything the app can make something of. */
export const dragCarries = (types: readonly string[] | undefined): boolean => {
	const kinds = dragKinds(types);
	return kinds.items || kinds.files || kinds.url || kinds.text;
};
