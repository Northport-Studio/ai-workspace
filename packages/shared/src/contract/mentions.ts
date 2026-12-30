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
