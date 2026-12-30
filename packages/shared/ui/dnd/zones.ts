/**
 * Drop zones on the page (F49): an element says which registered target it is (`registerDropTarget`'s kind, and
 * which one of that kind) with three attributes, and a drag layer finds the zone under the pointer from the event's
 * target. `DropTarget.svelte` writes the attributes; `dropStateOf` is the look a zone takes during a drag.
 */

export const DROP_KIND_ATTR = "data-drop-kind";
export const DROP_TARGET_ATTR = "data-drop-target";
/** The zone's name, for the hint ("Link to ENG-12"); Pane's `[data-drop]`. */
export const DROP_LABEL_ATTR = "data-drop";

export interface ZoneRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** The zone under a pointer: which target, its name and its box on screen. */
export interface DropZoneHit {
	kind: string;
	targetId: string;
	label: string;
	rect: ZoneRect;
}

/** The attributes that make an element a zone of target `kind`, instance `targetId`. */
export function dropZoneAttrs(kind: string, targetId: string, label: string): Record<string, string> {
	return { [DROP_KIND_ATTR]: kind, [DROP_TARGET_ATTR]: targetId, [DROP_LABEL_ATTR]: label };
}

interface ZoneElement {
	closest(selector: string): ZoneElement | null;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): ZoneRect;
}

/** The innermost zone holding `target` (a drag event's target), or null. */
export function dropZoneOf(target: unknown): DropZoneHit | null {
	const node = target as Partial<ZoneElement> | null;
	if (!node || typeof node.closest !== "function") return null;
	const el = node.closest(`[${DROP_KIND_ATTR}][${DROP_TARGET_ATTR}]`);
	if (!el) return null;
	const kind = el.getAttribute(DROP_KIND_ATTR);
	const targetId = el.getAttribute(DROP_TARGET_ATTR);
	if (!kind || !targetId) return null;
	const { left, top, width, height } = el.getBoundingClientRect();
	return { kind, targetId, label: el.getAttribute(DROP_LABEL_ATTR) ?? "", rect: { left, top, width, height } };
}

/** How a zone looks: `armed` while anything is dragged, `over` under the pointer, `reject` under it but refused. */
export type DropState = "idle" | "armed" | "over" | "reject";

export interface DropSession {
	/** Something is being dragged. */
	armed: boolean;
	/** The zone under the pointer and why it refuses, if it does. */
	over: { kind: string; targetId: string; refusal?: string } | null;
}

export function dropStateOf(zone: { kind: string; targetId: string }, session: DropSession): DropState {
	if (!session.armed) return "idle";
	const over = session.over;
	if (over && over.kind === zone.kind && over.targetId === zone.targetId) return over.refusal ? "reject" : "over";
	return "armed";
}
