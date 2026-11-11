/**
 * How a reference is drawn and dragged, from its kind alone. Every surface that shows a resource (a row, a chip, a
 * tab, a card) reads this, so a new kind works on all of them and no component compares kinds.
 */
import { canonicalKind, capabilitiesOf, entityKey, kindOf, type EntityRef } from "../../src/entity/index.ts";
import { itemOfEntity } from "../dnd/entity.ts";
import { setItemDrag, type DragItem } from "../dnd/item.ts";
import { ICONS, type IconName } from "../icons.ts";

export interface ResourceView {
	key: string;
	label: string;
	/** What it is ("Doc", "Branch"). */
	kindLabel: string;
	icon: IconName;
	/** Its name is a path, branch or hash. */
	mono: boolean;
	openable: boolean;
	draggable: boolean;
	expandable: boolean;
}

const iconOf = (name: string | undefined): IconName => (name && name in ICONS ? (name as IconName) : "file");

/** `label` wins over the ref's own; a ref with neither shows its id. A kind nobody registered draws plainly and can do nothing. */
export function resourceView(ref: EntityRef, label?: string): ResourceView {
	const kind = kindOf(ref);
	const caps = capabilitiesOf(ref);
	return {
		key: entityKey(ref),
		label: label ?? ref.label ?? ref.id,
		kindLabel: kind?.label ?? ref.kind,
		icon: iconOf(kind?.icon),
		mono: kind?.mono ?? false,
		openable: caps.openable,
		draggable: caps.draggable,
		expandable: caps.expandable,
	};
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|heic)$/i;

/**
 * The kind a context chip says after its name, lower case: "doc", "prototype", "upload". A file is named by what it
 * is, so a picture is an "image" (never a PDF) whatever the kind it came in as.
 */
export function kindWord(ref: EntityRef, label?: string): { word: string; icon?: IconName } {
	const name = label ?? ref.label ?? ref.id;
	const kind = canonicalKind(ref.kind);
	if ((kind === "file" || kind === "upload") && IMAGE.test(name)) return { word: kind === "upload" ? "upload" : "image", icon: "image" };
	if (kind === "file" && /\.pdf$/i.test(name)) return { word: "PDF" };
	return { word: (kindOf(ref)?.label ?? ref.kind).toLowerCase() };
}

/** The drag item of a reference, carrying what is shown, under the kind name drop targets already know. */
export const resourceItem = (ref: EntityRef, label?: string, slug?: string): DragItem => itemOfEntity({ ...ref, kind: canonicalKind(ref.kind), label: label ?? ref.label ?? ref.id }, slug);

/** A `dragstart` for anything that shows a reference: puts it on the one drag payload. */
export function startResourceDrag(event: DragEvent, ref: EntityRef, label?: string, slug?: string): void {
	setItemDrag(event.dataTransfer, resourceItem(ref, label, slug));
}

/**
 * What a row that keeps its own markup spreads on its root to drag as a reference: the one payload, the grab cursor is
 * the caller's `group cursor-grab`. `data-resource-item` lets the attach menu (Alt+A, the context menu) read what it is.
 * `extra` is what travels besides the reference: the words of a message or a selection.
 */
export function resourceDrag(ref: EntityRef, label?: string, extra?: Record<string, unknown>): { draggable: boolean; ondragstart?: (event: DragEvent) => void; "data-resource"?: string; "data-resource-item"?: string } {
	const view = resourceView(ref, label);
	if (!view.draggable) return { draggable: false };
	const base = resourceItem(ref, label);
	const item: DragItem = extra ? { ...base, data: { ...base.data, ...extra } } : base;
	return {
		draggable: true,
		ondragstart: (event) => setItemDrag(event.dataTransfer, item),
		"data-resource": view.key,
		"data-resource-item": JSON.stringify(item),
	};
}

/** Enter or Space on an element that acts as a button (a real `<button>` cannot be dragged in every browser). */
export function activateOnKey(event: KeyboardEvent, run: () => void): void {
	if (event.key !== "Enter" && event.key !== " ") return;
	if (event.target !== event.currentTarget) return;
	event.preventDefault();
	run();
}
