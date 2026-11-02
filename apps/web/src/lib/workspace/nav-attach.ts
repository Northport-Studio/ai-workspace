/**
 * What dropping one thing on another row of the sidebar does, as pure functions: whether a row takes it (from what
 * each kind accepts) and how it is handled. What a project takes with a dropped item (everything it depends on) is
 * the API's resolver's (`resolveContext`). `NavItemActions.attach` (nav-items.svelte.ts) does the changes.
 */
import { entityOfFlat, refusalOf, registerBuiltinEntityKinds, type EntityRef, type FlatRef } from "@yard/shared/entity";
import type { WorkRef } from "@yard/shared/ui";

registerBuiltinEntityKinds();

/** The kinds of row something can be dropped on. */
export type AttachTarget = "doc" | "project" | "research" | "prototype" | "canvas";

const TARGETS: readonly string[] = ["doc", "project", "research", "prototype", "canvas"];

/** What can take a drop: the kinds whose descriptor holds anything. Boards and the lower places are out of scope. */
export function attachTargetOf(ref: Pick<WorkRef, "kind">): AttachTarget | null {
	return TARGETS.includes(ref.kind) ? (ref.kind as AttachTarget) : null;
}

/** What a drop does: reference it in a doc, attach it to a project or prototype, open the target to place it, or nothing. */
export type DropRoute = "doc" | "project" | "prototype" | "open" | "rejected";

const entityOf = (ref: Pick<WorkRef, "kind" | "id"> & Partial<WorkRef> & { ref?: FlatRef["ref"] }): EntityRef => entityOfFlat({ ...ref, label: ref.label }) ?? { kind: ref.kind as EntityRef["kind"], id: ref.id };

/**
 * Why `target` does not take `source`, or null when it does. One rule for every row, from what each kind accepts
 * (`@yard/shared/entity`): a thing is never dropped on itself, and a kind that is not listed is refused with its name.
 */
export function dropRefusal(target: Pick<WorkRef, "kind" | "id">, source: Pick<WorkRef, "kind" | "id"> & Partial<WorkRef> & { ref?: FlatRef["ref"] }): string | null {
	if (!attachTargetOf(target)) return "Nothing can be dropped here";
	return refusalOf(entityOf(target), entityOf(source));
}

/** How `source` dropped on `target` is handled. */
export function routeDrop(target: Pick<WorkRef, "kind" | "id">, source: Pick<WorkRef, "kind" | "id"> & Partial<WorkRef> & { ref?: FlatRef["ref"] }): DropRoute {
	const kind = attachTargetOf(target);
	if (!kind || dropRefusal(target, source)) return "rejected";
	switch (kind) {
		case "doc":
		case "project":
		case "prototype":
			return kind;
		default:
			// An investigation or a canvas lives on a sheet of its own: it is opened, and the item is placed there.
			return "open";
	}
}

/** What a drop ends in. Every pair has one of these, and a refusal always has its reason. */
export type DropOutcome = { result: "attached"; route: Exclude<DropRoute, "rejected" | "open"> } | { result: "opens"; route: "open" } | { result: "refused"; reason: string };

/**
 * The one answer for a pair: what a quick drop of `source` on `target` does. `accepts` of the registered targets is
 * `result !== "refused"`, so the highlight and the result cannot disagree.
 */
export function dropOutcome(target: Pick<WorkRef, "kind" | "id">, source: Pick<WorkRef, "kind" | "id"> & Partial<WorkRef> & { ref?: FlatRef["ref"] }): DropOutcome {
	const reason = dropRefusal(target, source);
	if (reason) return { result: "refused", reason };
	const route = routeDrop(target, source);
	if (route === "rejected") return { result: "refused", reason: "Not taken here" };
	return route === "open" ? { result: "opens", route } : { result: "attached", route };
}

/** Where a drop target's name is looked up; each answers undefined for an id it does not know. */
export interface TargetNames {
	doc(id: string): string | undefined;
	prototype(id: string): string | undefined;
	project(id: string): string | undefined;
	/** A canvas's tab name, or an investigation's question. */
	sheet(id: string): string | undefined;
}

const UNNAMED: Record<AttachTarget, string> = { doc: "Untitled", prototype: "the prototype", project: "the project", canvas: "the canvas", research: "the research project" };

/**
 * The name of the row a drop landed on, as its toasts say it. A registered target gets only its kind and id, and
 * the dragged item's label is not the row's: it is looked up here, with a plain fallback while it is not known.
 */
export function targetLabel(kind: AttachTarget, id: string, names: TargetNames): string {
	const name = kind === "canvas" || kind === "research" ? names.sheet(id) : names[kind](id);
	return name || UNNAMED[kind];
}
