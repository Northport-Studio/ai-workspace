/**
 * What the paperclip's search offers in every chat: the workspace's docs, prototypes, canvases and pinned blocks, each
 * marked as in the chat's own place or elsewhere (then it is attached as a link and stays where it is). Pure: the chat
 * gathers the rows from the session, this says which are the place's own. A row picked is dropped on the chat as its
 * `WorkRef`, the same as dragging it there.
 */
import type { ComposerAttachItem, IconName, WorkRef } from "@yard/shared/ui";

/** The chat's own place, as far as what it holds goes. */
export type AttachPlace =
	| { kind: "workspace" }
	| { kind: "canvas"; sheetId: string }
	| { kind: "project"; links: readonly string[] }
	| { kind: "doc"; docId: string }
	| { kind: "elsewhere" };

export interface AttachSource {
	docs: { id: string; title: string; sheetId: string | null }[];
	prototypes: { id: string; title: string; sheetId: string | null }[];
	canvases: { id: string; name: string }[];
	blocks: { id: string; title: string; sheetId: string | null; type: string; tab: string }[];
}

export interface AttachEntry {
	item: ComposerAttachItem;
	ref: WorkRef;
}

const ICON: Record<"doc" | "prototype" | "canvas" | "block", IconName> = { doc: "file-text", prototype: "monitor", canvas: "board", block: "square-dashed" };

/** Every row of the search, the place's own first, each once. */
export function attachEntries(place: AttachPlace, source: AttachSource): AttachEntry[] {
	const entries: AttachEntry[] = [];
	const seen = new Set<string>();
	const add = (ref: WorkRef, kind: string, here: boolean) => {
		const key = `${ref.kind}:${ref.id}`;
		if (seen.has(key)) return;
		seen.add(key);
		entries.push({ ref, item: { id: key, label: ref.label, icon: ICON[ref.kind as keyof typeof ICON] ?? "square-dashed", kind: here ? hereWord(place) : kind, here } });
	};
	const all = place.kind === "workspace";
	for (const doc of source.docs) add({ kind: "doc", id: doc.id, label: doc.title || "Untitled" }, "Doc", all || (place.kind === "doc" && place.docId === doc.id));
	for (const row of source.prototypes) add({ kind: "prototype", id: row.id, label: row.title || "Prototype", sheetId: row.sheetId, blockType: "prototype" }, "Prototype", all || (place.kind === "canvas" && place.sheetId === row.sheetId) || (place.kind === "project" && place.links.includes(row.id)));
	for (const canvas of source.canvases) add({ kind: "canvas", id: canvas.id, label: canvas.name || "Canvas" }, "Canvas", all || (place.kind === "canvas" && place.sheetId === canvas.id));
	for (const block of source.blocks) add({ kind: "block", id: block.id, label: block.title || "Block", sheetId: block.sheetId, blockType: block.type }, block.tab, all || (place.kind === "canvas" && place.sheetId === block.sheetId) || (place.kind === "project" && place.links.includes(block.id)));
	return [...entries.filter((entry) => entry.item.here), ...entries.filter((entry) => !entry.item.here)];
}

/** The tag of a row in the place: "In this project". */
export function hereWord(place: AttachPlace): string {
	return place.kind === "project" ? "In this project" : place.kind === "canvas" ? "On this canvas" : place.kind === "doc" ? "In this doc" : "In the workspace";
}

/** The heading over the place's own rows. */
export function hereHeading(place: AttachPlace): string {
	return place.kind === "project" ? "In this project" : place.kind === "canvas" ? "On this canvas" : place.kind === "doc" ? "In this doc" : "In this workspace";
}
