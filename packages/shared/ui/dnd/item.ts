/**
 * The one drag payload of the workspace. Every drag source (a sidebar row, a Files row, a chat tab, a block) hands
 * over `DragItem`s with `setItemDrag`; every drop target reads them with `readDrop`, which also turns the legacy
 * payloads, files from the OS, addresses and plain text into the same shape. What happens on a drop is decided by
 * the item and the target (see `registry.ts`), never by a MIME type.
 */

/** The one drag type: a JSON list of `DragItem`. Lower case, as browsers fold types. */
export const ITEM_DRAG_TYPE = "application/x-yard-item";

/** The payloads older builds wrote. Only `readDrop` and `dragCarries` look at them, for one release. */
const LEGACY_REF = "yard/ref";
const LEGACY_BLOCK = "application/x-yard-block";
const LEGACY_FILE = "application/x-yard-file";

/**
 * Open string: `doc`, `prototype`, `project`, `research`, `canvas`, `board`, `monitor`, `repo`, `chat`, `file`,
 * `image`, `text`, `url`, or `block:<blockType>` for a block of a canvas.
 */
export type ItemType = string;

/** Where an item lives, so a copy can remember its origin. */
export interface ItemSource {
	boardId?: string | null;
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

/** The shape of a legacy `yard/ref`, a `WorkRef`. */
interface LegacyRef {
	kind?: string;
	id?: string;
	label?: string;
	boardId?: string | null;
	sheetId?: string | null;
	blockType?: string;
	repoId?: string;
	path?: string;
}

/** A `WorkRef` as an item: a block becomes `block:<blockType>`. */
export function itemOfRef(ref: LegacyRef): DragItem | null {
	if (typeof ref.kind !== "string" || typeof ref.id !== "string") return null;
	const type = ref.kind === "block" && ref.blockType ? `block:${ref.blockType}` : ref.kind;
	const source: ItemSource = {};
	if (ref.boardId !== undefined) source.boardId = ref.boardId;
	if (ref.sheetId !== undefined) source.sheetId = ref.sheetId;
	if (ref.repoId) source.repoId = ref.repoId;
	if (ref.path) source.path = ref.path;
	return { type, id: ref.id, label: String(ref.label ?? "Untitled"), source };
}

/** An item as the `WorkRef` fields the composer's chips use. */
export function refFieldsOfItem(item: DragItem): LegacyRef {
	const kind = baseType(item.type);
	return {
		kind,
		id: item.id,
		label: item.label,
		...(item.source.boardId !== undefined ? { boardId: item.source.boardId } : {}),
		...(item.source.sheetId !== undefined ? { sheetId: item.source.sheetId } : {}),
		...(blockTypeOf(item) ? { blockType: blockTypeOf(item) } : {}),
		...(item.source.repoId ? { repoId: item.source.repoId } : {}),
		...(item.source.path ? { path: item.source.path } : {}),
	};
}

const URL_LINE = /^https?:\/\/\S+$/i;

/**
 * What a drop (or a paste: `ClipboardEvent.clipboardData` is a `DataTransfer`) carries, as items. The app's own
 * payload comes first; legacy payloads, OS files, web addresses and plain text follow, so a target never reads a
 * MIME type itself. Only readable in a `drop`/`paste`: during a drag the browser hides the data (use `dragCarries`).
 */
export function readDrop(data: DataTransfer | null | undefined): DragItem[] {
	if (!data) return [];
	const own = parse(data.getData(ITEM_DRAG_TYPE));
	if (Array.isArray(own)) {
		const items = own.filter(isItem).map((item) => ({ ...item, label: String(item.label ?? "Untitled"), source: item.source ?? {} }));
		if (items.length) return items;
	}
	const ref = parse(data.getData(LEGACY_REF));
	if (ref && typeof ref === "object") {
		const item = itemOfRef(ref as LegacyRef);
		if (item) return [item];
	}
	const fileRow = data.getData(LEGACY_FILE);
	if (fileRow) {
		const value = parse(fileRow) as { path?: unknown; root?: unknown } | undefined;
		if (value && typeof value.path === "string" && value.path) {
			const name = value.path.split("/").pop() || value.path;
			return [{ type: "file", id: value.path, label: name, source: { path: value.path }, data: { root: value.root } }];
		}
	}
	const blocks = data.getData(LEGACY_BLOCK);
	if (blocks) {
		const ids = blocks.split(/\s+/).filter(Boolean);
		if (ids.length) return ids.map((id) => ({ type: "block", id, label: id, source: {} }));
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
	/** Carries app items (own or legacy). */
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
	const items = list.includes(ITEM_DRAG_TYPE) || list.includes(LEGACY_REF) || list.includes(LEGACY_FILE) || list.includes(LEGACY_BLOCK);
	const files = list.includes("Files");
	const url = list.includes("text/uri-list");
	return { items, files, url, text: !items && !files && !url && list.includes("text/plain") };
}

/** Whether a drag in flight carries anything the app can make something of. */
export const dragCarries = (types: readonly string[] | undefined): boolean => {
	const kinds = dragKinds(types);
	return kinds.items || kinds.files || kinds.url || kinds.text;
};
