/**
 * The older forms of "what this message is given" read as things. A request (and a queued message, which keeps the
 * request's fields) may name blocks of other tabs, docs, canvases, monitors, stats and files each in a field of its
 * own; the resolver takes one list of `EntityRef`s. The blocks of the sheet the message was sent from are not here:
 * an empty selection there means the pins (or everything), which `givenOfSheet` decides.
 */
import { splitContextIds } from "@yard/shared/canvas";
import type { ChatContextCanvas, ChatContextDoc, ChatContextLink, ContextEntity } from "@yard/shared/contract";
import { entityOfPath, type EntityRef, type PathLookup } from "@yard/shared/entity";

export interface BodyContext {
	/** Blocks picked on other tabs than the one the message was sent from. */
	others?: { sheetId: string | null; blockIds: string[] }[];
	contextDocs?: ChatContextDoc[] | null;
	contextCanvases?: ChatContextCanvas[] | null;
	monitorIds?: string[];
	statIds?: string[];
	context?: ContextEntity[] | null;
	contextPaths?: string[] | null;
}

/** A thing attached from elsewhere (`ChatContextLink`) as the thing it is. A chat is named only: it has no files. */
export function entityOfLink(link: ChatContextLink): EntityRef {
	const label = link.label || undefined;
	switch (link.kind) {
		case "block":
			return { kind: "block", id: link.id, ...(label ? { label } : {}) };
		case "prototype":
			return { kind: "block", blockType: "prototype", id: link.id, ...(label ? { label } : {}) };
		case "file":
			return { kind: "file", id: link.id, ...(label ? { label } : {}) };
		default:
			return { kind: link.kind, id: link.id, ...(label ? { label } : {}) };
	}
}

/**
 * Every thing a message gives beyond its own sheet's selection, in the order the fields were read: blocks of other
 * tabs, docs, canvases, monitors, stats, then the things and files given as such.
 */
export function entitiesOfBody(body: BodyContext, options: { lookup?: PathLookup } = {}): EntityRef[] {
	const out: EntityRef[] = [];
	for (const tab of body.others ?? []) {
		// Single screens of a prototype travel as `<block>#<screen>`: the block, narrowed to those screens.
		const { ids, screens } = splitContextIds(tab.blockIds);
		for (const id of ids) out.push({ kind: "block", id, scope: { sheetId: tab.sheetId }, ...(screens.get(id)?.size ? { parts: [...screens.get(id)!] } : {}) });
	}
	// A doc is named by its id: it is read from whichever document keeps it (the host looks in each it may open).
	for (const ask of body.contextDocs ?? []) out.push({ kind: "doc", id: ask.docId, ...(!ask.whole && ask.sections?.length ? { parts: ask.sections } : {}) });
	for (const ask of body.contextCanvases ?? []) out.push({ kind: "canvas", id: ask.sheetId });
	for (const id of body.monitorIds ?? []) out.push({ kind: "monitor", id });
	for (const id of body.statIds ?? []) out.push({ kind: "stat", id });
	for (const ref of body.context ?? []) out.push(ref as EntityRef);
	for (const path of body.contextPaths ?? []) out.push(entityOfPath(path, options.lookup));
	return out;
}
