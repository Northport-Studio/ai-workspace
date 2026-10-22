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

/** The fields a request's tab logic reads (the place's own picks, blocks of other tabs, docs, canvases, monitors). */
export interface PlaceFields {
	contextBlockIds?: string[];
	blocks?: { sheetId: string | null; blockId: string }[];
	contextDocs?: ChatContextDoc[];
	contextCanvases?: ChatContextCanvas[];
	monitorIds?: string[];
	context?: ContextEntity[];
}

/**
 * A request that gives its context as things (`context`), with the things the turn's own logic decides on moved to
 * where it reads them: a block without a tab is the place's own pick (the pins step aside for it, a canvas refuses
 * it), a block with one is read from that tab, a screen of a prototype travels as `<block>#<screen>`. Docs, canvases
 * and monitors join their lists, so the message keeps showing them. What else is given stays given as a thing.
 * `own: false` (a request made on no tab yet: an investigation, a goal) puts a block without a tab on the first tab.
 */
export function placeFieldsOf<B extends PlaceFields>(body: B, options: { own?: boolean } = {}): B & PlaceFields {
	if (!body.context?.length) return body;
	const own = [...(body.contextBlockIds ?? [])];
	const blocks = [...(body.blocks ?? [])];
	const docs = [...(body.contextDocs ?? [])];
	const canvases = [...(body.contextCanvases ?? [])];
	const monitors = [...(body.monitorIds ?? [])];
	const rest: ContextEntity[] = [];
	for (const ref of body.context) {
		if (ref.kind === "block") {
			const ids = ref.parts?.length ? ref.parts.map((part) => `${ref.id}#${part}`) : [ref.id];
			const sheetId = ref.scope?.sheetId;
			if (sheetId === undefined && options.own !== false) own.push(...ids);
			else blocks.push(...ids.map((blockId) => ({ sheetId: sheetId ?? null, blockId })));
		} else if (ref.kind === "doc") docs.push({ docId: ref.id, whole: !ref.parts?.length, ...(ref.parts?.length ? { sections: ref.parts } : {}) });
		else if (ref.kind === "canvas") canvases.push({ sheetId: ref.id });
		else if (ref.kind === "monitor") monitors.push(ref.id);
		else rest.push(ref);
	}
	return {
		...body,
		...(own.length ? { contextBlockIds: [...new Set(own)] } : {}),
		...(blocks.length ? { blocks } : {}),
		...(docs.length ? { contextDocs: docs } : {}),
		...(canvases.length ? { contextCanvases: canvases } : {}),
		...(monitors.length ? { monitorIds: [...new Set(monitors)] } : {}),
		context: rest,
	};
}
