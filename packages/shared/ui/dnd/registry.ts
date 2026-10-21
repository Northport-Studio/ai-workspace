/**
 * The two registries that make drag, drop and paste one system.
 *
 * - An **item type** says what a thing is: its label and icon, how it is read from a drag, and how it becomes a
 *   canvas block, a doc node, a file entry or a chat reference.
 * - A **drop target** says what a surface accepts and does with it: `quick` (the natural place), `place` (an exact
 *   point, after the hold) and `preview` (where it will land).
 *
 * A new object type registers one descriptor and works on every target that accepts what its descriptor can
 * become; a surface registers once and takes every type that fits. Neither edits the other.
 */
import { baseType, type DragItem, type ItemType } from "./item.ts";

/** A point in the target's own coordinates (canvas units, or px in a doc's wrapper). */
export interface DropPoint {
	x: number;
	y: number;
}

/** What an item becomes on a canvas: a block of `type` with these fields (the canvas adds geometry). */
export interface CanvasBlockDraft {
	type: string;
	fields: Record<string, unknown>;
}

/** What an item becomes in a doc: a node of `node` with attributes. */
export interface DocNodeDraft {
	node: string;
	attrs: Record<string, unknown>;
}

/** What an item becomes among a project's, prototype's or investigation's files. */
export interface FileEntryDraft {
	name: string;
	/** A path under the workspace, when the item is a file already. */
	path?: string;
	/** The address to keep as a link, when it is not a file. */
	href?: string;
}

export interface ItemTypeDescriptor {
	/** The `ItemType` (`doc`, `block:note`, …). A base type (`block`) stands for all of its `block:*` types. */
	type: ItemType;
	label: string;
	icon: string;
	asCanvasBlock?(item: DragItem): CanvasBlockDraft | null;
	/** `context.sheetId` is the document the doc is kept in (null: the workspace's own): a block of it is placed, anything else is a link card. */
	asDocNode?(item: DragItem, context?: { sheetId?: string | null; slugOf?: (repoId: string) => string | undefined }): DocNodeDraft | null;
	asFile?(item: DragItem): FileEntryDraft | null;
	/** The reference the chat takes: `@label`, or a chip. */
	asRef?(item: DragItem): { label: string; mention: string } | null;
	/** One line under the pointer while dragging (defaults to the label). */
	preview?(item: DragItem): string;
}

const types = new Map<ItemType, ItemTypeDescriptor>();

/** Registers a type; a later registration of the same type replaces the earlier one. Returns an unregister. */
export function registerItemType(descriptor: ItemTypeDescriptor): () => void {
	types.set(descriptor.type, descriptor);
	return () => {
		if (types.get(descriptor.type) === descriptor) types.delete(descriptor.type);
	};
}

/** The descriptor of an item: its exact type, else its base type (`block:note` → `block`). */
export const itemTypeOf = (item: Pick<DragItem, "type"> | ItemType): ItemTypeDescriptor | undefined => {
	const type = typeof item === "string" ? item : item.type;
	return types.get(type) ?? types.get(baseType(type));
};

/** Why a target refuses an item. */
export interface Refusal {
	reason: string;
}

/** What a target did with a quick drop: a notice for the toast and the references to offer in chat. */
export interface DropResult {
	/** Toast text: "Added <item> to <target>". */
	notice?: string;
	/** The references the chat can mention, as `@name`. */
	mentions?: string[];
}

export interface DropContext {
	/** Which surface instance (a doc id, a canvas id, a project id) is the target. */
	targetId: string;
	/** The point of a precise drop, in the target's coordinates. */
	point?: DropPoint;
}

export interface DropTargetDescriptor {
	/** The target's kind: `doc`, `canvas`, `prototype`, `project`, `research`, `chat`. */
	kind: string;
	/** Whether this target takes the item at all (its own id lets it refuse itself and read-only targets). */
	accepts(item: DragItem, targetId: string): boolean | Refusal;
	/** The natural place: appended, a new block at the pointer, added to the files. */
	quick(items: DragItem[], context: DropContext): DropResult | void | Promise<DropResult | void>;
	/** An exact place, after the hold opened the target. Without it a hold falls back to `quick`. */
	place?(items: DragItem[], context: DropContext & { point: DropPoint }): DropResult | void | Promise<DropResult | void>;
	/** Where the items would land, for the live preview. Null clears it. */
	preview?(items: DragItem[], context: DropContext & { point: DropPoint }): void;
	/** The target needs opening before a precise drop (a row of the sidebar); the hold calls this. */
	open?(targetId: string): void | Promise<void>;
}

const targets = new Map<string, DropTargetDescriptor>();

export function registerDropTarget(descriptor: DropTargetDescriptor): () => void {
	targets.set(descriptor.kind, descriptor);
	return () => {
		if (targets.get(descriptor.kind) === descriptor) targets.delete(descriptor.kind);
	};
}

export const dropTargetOf = (kind: string): DropTargetDescriptor | undefined => targets.get(kind);

/** The items of `items` a target takes, and the first refusal when it takes none. */
export function acceptedBy(kind: string, targetId: string, items: readonly DragItem[]): { items: DragItem[]; refusal?: string } {
	const target = targets.get(kind);
	if (!target) return { items: [], refusal: "Nothing can be dropped here" };
	const taken: DragItem[] = [];
	let refusal: string | undefined;
	for (const item of items) {
		const verdict = target.accepts(item, targetId);
		if (verdict === true) taken.push(item);
		else if (verdict !== false && typeof verdict === "object") refusal ??= verdict.reason;
		else refusal ??= `${itemTypeOf(item)?.label ?? item.label} cannot be dropped here`;
	}
	return { items: taken, refusal: taken.length ? undefined : refusal };
}

/** Every registered kind of target, for tests and the catalog. */
export const registeredTargets = (): string[] => [...targets.keys()];
export const registeredTypes = (): ItemType[] => [...types.keys()];
