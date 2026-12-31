/**
 * Objects of the org's registry in Chat: a `#` suggestion of the composer, and the reference a channel or a thread
 * links (Link channel to an object…, Link thread, a drop on the thread's link bar).
 */
import type { ObjectDragPayload, ObjectSearchHit } from "@yard/shared/contract";
import type { ComposerSuggestion } from "#lib/composer/types.ts";
import { chipType, kindIcon, objectHref } from "#lib/shell/chip/objects.ts";

type Hit = Pick<ObjectSearchHit, "id" | "kind" | "refId" | "key" | "path" | "title" | "projectId"> & { projectKey?: string | null };

/** The groups of the `#` menu and the link pickers: the conversation's project, the org's other projects, the rest. */
export const OBJECT_GROUPS = ["This project", "Other projects", "Other objects"] as const;

/** The reference a message or a channel keeps: `item:SHED-41` for an item, else `<kind>:<id>`. */
export const objectRef = (hit: Pick<Hit, "kind" | "refId" | "key">): string => (hit.kind === "item" && hit.key ? `item:${hit.key}` : `${hit.kind}:${hit.refId}`);

/** What the object is called: an item's key and title, else its title or path. */
export const objectTitle = (hit: Pick<Hit, "kind" | "key" | "title" | "path" | "refId">): string => (hit.kind === "item" && hit.key ? `${hit.key} ${hit.title ?? ""}`.trim() : (hit.title ?? hit.path ?? hit.refId));

/** A search hit as a `#` suggestion: an item types its key, anything else is linked as a chip only. */
export function objectSuggestion(org: string, hit: ObjectSearchHit, here: boolean): ComposerSuggestion {
	return {
		id: `o:${hit.id}`,
		label: objectTitle(hit),
		token: hit.kind === "item" && hit.key ? `#${hit.key} ` : "",
		icon: kindIcon(hit.kind),
		meta: here ? hit.kind : [hit.kind, hit.projectKey ?? "Other objects"].join(" · "),
		link: { type: chipType(hit.kind), ref: objectRef(hit), title: hit.title ?? hit.path ?? hit.refId, href: objectHref(org, hit) },
	};
}

/** A dropped object (`ObjectDragPayload`) as the reference to link. */
export const droppedRef = (drop: ObjectDragPayload): string => objectRef(drop);
