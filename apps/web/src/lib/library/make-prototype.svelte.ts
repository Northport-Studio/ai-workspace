/**
 * A doc's Start work menu: the plan, or a prototype made from the doc.
 */
import type { SplitItem } from "@yard/shared/ui";
import type { DocWork } from "./start-from-selection.svelte.ts";

/**
 * A32: what a doc's Start work offers besides the plan. "Make a prototype" asks an agent for a `.yproto` from the doc
 * (`POST /v1/projects/{project}/docs/{doc}/start-work`, kind `prototype`): it is an item like any other work.
 */
export const DOC_START_ITEMS: SplitItem[] = [
	{ id: "plan", label: "Turn into a plan and items", icon: "list-checks", hint: "Claude writes a plan to approve, then makes the items" },
	{ id: "prototype", label: "Make a prototype", icon: "app-window", hint: "Claude makes a .yproto from this doc" },
];

/** The doc page's Start work menu, picked by id. */
export function startFromDoc(work: DocWork, id: string): Promise<unknown> {
	return work.start(id === "prototype" ? "prototype" : "plan");
}
