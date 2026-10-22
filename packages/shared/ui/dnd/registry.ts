/**
 * The drop targets: what a surface accepts and does with it, `quick` (the natural place), `place` (an exact point,
 * after the hold) and `preview` (where it will land). What a dropped thing *is*, and what it becomes on a canvas,
 * in a doc or among files, is its kind's (`src/entity`, read through `convert.ts`): a new kind works on every
 * target that takes what it becomes, and a surface registers once and takes every kind that fits.
 */
import { kindLabelOf } from "./convert.ts";
import type { DragItem } from "./item.ts";

/** A point in the target's own coordinates (canvas units, or px in a doc's wrapper). */
export interface DropPoint {
	x: number;
	y: number;
}

export type { CanvasBlockDraft, DocNodeDraft, FileEntryDraft } from "../../src/entity/becomes.ts";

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
		else refusal ??= `${kindLabelOf(item) ?? item.label} cannot be dropped here`;
	}
	return { items: taken, refusal: taken.length ? undefined : refusal };
}

/** Every registered kind of target, for tests and the catalog. */
export const registeredTargets = (): string[] => [...targets.keys()];
