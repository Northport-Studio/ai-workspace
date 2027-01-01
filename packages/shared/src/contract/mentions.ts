/**
 * Search, mentions and the drag payload of the object model (plan D, DM15). One search over the object registry serves
 * the command palette and Files search; one drag payload (`application/x-yard-object`) carries any object from any
 * list to any drop target; one resolver reads `@person`, `@agent` and `#KEY-n` in text.
 */
import { z } from "zod";

/** The MIME type of a dragged object; its data is an `ObjectDragPayload` as JSON. */
export const OBJECT_DRAG_MIME = "application/x-yard-object";

/** What is dragged: enough to show a chip and to resolve the object again (`id` is its `obj_…`). */
export const ObjectDragPayload = z
	.object({
		v: z.literal(1),
		id: z.string().regex(/^obj_[a-z0-9]+$/),
		kind: z.string().min(1).max(64),
		/** The thing's own id (`itm_…`, `usr_…`) or its path. */
		refId: z.string().min(1).max(600),
		projectId: z.string().nullable(),
		title: z.string().max(300).nullable(),
		path: z.string().max(1000).nullable(),
		/** `SHED-41` for an item. */
		key: z.string().max(40).nullable().default(null),
	})
	.meta({ id: "ObjectDragPayload" });
export type ObjectDragPayload = z.infer<typeof ObjectDragPayload>;

/** Reads a drop's data (`DataTransfer.getData(OBJECT_DRAG_MIME)`); null for anything else. */
export function readObjectDrag(data: string | null | undefined): ObjectDragPayload | null {
	if (!data) return null;
	try {
		const r = ObjectDragPayload.safeParse(JSON.parse(data));
		return r.success ? r.data : null;
	} catch {
		return null;
	}
}

export const ObjectSearchHit = ObjectDragPayload.omit({ v: true })
	.extend({ projectKey: z.string().nullable(), updatedAt: z.string() })
	.meta({ id: "ObjectSearchHit" });
export type ObjectSearchHit = z.infer<typeof ObjectSearchHit>;

export const ObjectSearchResult = z.object({ results: z.array(ObjectSearchHit) }).meta({ id: "ObjectSearchResult" });
export type ObjectSearchResult = z.infer<typeof ObjectSearchResult>;

/** A mention as written: `@alex`, `@alex@example.com`, `@reviewer` (an agent), `#SHED-41` (an item). */
export const MentionToken = z.object({ text: z.string(), kind: z.enum(["person-or-agent", "item"]), name: z.string(), start: z.number().int(), end: z.number().int() });
export type MentionToken = z.infer<typeof MentionToken>;

const MENTION = /(^|[\s(])(?:@([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+|[A-Za-zÀ-ÿ][\w-]*)|#([A-Z][A-Z0-9]{1,9}-\d{1,9}))/g;

/** The mentions in a text, in order (an address ends at a letter or digit; `#KEY-n` keys are upper case). */
export function mentionTokens(text: string): MentionToken[] {
	const out: MentionToken[] = [];
	for (const m of text.matchAll(MENTION)) {
		const start = m.index! + m[1]!.length;
		const raw = m[0].slice(m[1]!.length);
		if (m[3]) out.push({ text: raw, kind: "item", name: m[3], start, end: start + raw.length });
		else out.push({ text: raw, kind: "person-or-agent", name: m[2]!.toLowerCase(), start, end: start + raw.length });
	}
	return out;
}

export const MentionResolveBody = z.object({ text: z.string().max(20_000) }).meta({ id: "MentionResolveBody" });

export const ResolvedMention = z
	.object({
		text: z.string(),
		start: z.number().int(),
		end: z.number().int(),
		/** What it names; null when nothing (or nothing the caller may see) has that name. */
		object: ObjectSearchHit.nullable(),
	})
	.meta({ id: "ResolvedMention" });
export const MentionResolveResult = z.object({ mentions: z.array(ResolvedMention) }).meta({ id: "MentionResolveResult" });
export type MentionResolveResult = z.infer<typeof MentionResolveResult>;

/**
 * Chips and hover previews (F48) look objects up by their `obj_…` id, many at once: what each is now and whether the
 * caller may open it. `missing` is gone (or never was), `no-access` exists but is not the caller's to see (its title
 * is not given), `archived` is in an archived project.
 */
export const OBJECT_RESOLVE_MAX = 100;
export const ObjectRefState = z.enum(["ok", "missing", "no-access", "archived"]).meta({ id: "ObjectRefState" });
export type ObjectRefState = z.infer<typeof ObjectRefState>;
export const ObjectResolveBody = z.object({ ids: z.array(z.string().max(64)).min(1).max(OBJECT_RESOLVE_MAX) }).meta({ id: "ObjectResolveBody" });
export const ObjectResolved = z.object({ id: z.string(), state: ObjectRefState, object: ObjectSearchHit.nullable() }).meta({ id: "ObjectResolved" });
export type ObjectResolved = z.infer<typeof ObjectResolved>;
export const ObjectResolveResult = z.object({ objects: z.array(ObjectResolved) }).meta({ id: "ObjectResolveResult" });
export type ObjectResolveResult = z.infer<typeof ObjectResolveResult>;

/** One link to an object (a backlink): what links to it, how, and the quoted text when the link is in a body. */
export const ObjectBacklink = z
	.object({ id: z.string(), relation: z.string(), quote: z.string().nullable(), createdAt: z.string(), object: ObjectSearchHit })
	.meta({ id: "ObjectBacklink" });
export type ObjectBacklink = z.infer<typeof ObjectBacklink>;
export const ObjectBacklinks = z.object({ backlinks: z.array(ObjectBacklink), truncated: z.boolean() }).meta({ id: "ObjectBacklinks" });
export type ObjectBacklinks = z.infer<typeof ObjectBacklinks>;
