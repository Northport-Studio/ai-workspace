import { z } from "zod";

/**
 * One link between two things of a workspace (`entity_link`). Both ends are entity keys (`entityKey`: `<kind>:<id>`);
 * `origin` is where the link was made (a doc, a message, a comment), so removing the mention there removes the link.
 */
export const LinkRelation = z.enum(["mentions", "references", "attached", "started_from"]).meta({ id: "LinkRelation" });
export type LinkRelation = z.infer<typeof LinkRelation>;

/** An entity key: `<kind>:<id>`, the shape `entityKey` writes. */
export const EntityKeyString = z.string().min(3).max(600).regex(/^[a-z][a-z0-9-]*:.+$/, "an entity key: <kind>:<id>");

export const EntityLinkDto = z
	.object({
		id: z.string(),
		from: z.object({ key: z.string(), kind: z.string() }),
		to: z.object({ key: z.string(), kind: z.string() }),
		relation: LinkRelation,
		/** Where it was made: a doc, a message, a comment; equals `from.key` for Attach. */
		origin: z.string(),
		/** What the link says about the passage it came from (a doc selection's quote for `started_from`). */
		quote: z.string().nullable(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "EntityLink" });
export type EntityLinkDto = z.infer<typeof EntityLinkDto>;

/** What links from a thing and what links to it, as the caller may see them. */
export const LinksDto = z
	.object({
		key: z.string(),
		/** "This links": what the thing mentions or references. */
		outgoing: z.array(EntityLinkDto),
		/** "Links here": what mentions, references or started from it. */
		incoming: z.array(EntityLinkDto),
		/** "Attached": what was attached to it by hand (also listed nowhere else). */
		attached: z.array(EntityLinkDto),
		/** Titles of the listed other ends, by key, where the workspace knows one (from its search index). */
		titles: z.record(z.string(), z.string()),
	})
	.meta({ id: "Links" });
export type LinksDto = z.infer<typeof LinksDto>;

export const AttachLinkBody = z
	.object({
		/** What it is attached to. */
		to: EntityKeyString,
		/** What is attached. */
		thing: EntityKeyString,
	})
	.meta({ id: "AttachLinkBody" });
export type AttachLinkBody = z.infer<typeof AttachLinkBody>;

/** The kind part of an entity key (`doc:abc` → `doc`). */
export const kindOfKey = (key: string): string => key.slice(0, Math.max(0, key.indexOf(":")));
