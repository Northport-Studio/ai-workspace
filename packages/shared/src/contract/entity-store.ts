import { z } from "zod";

/**
 * The entity store's wire shapes (`/v1/workspaces/{ws}/entities`). An entity is an id and a kind; everything else is
 * its components, keyed by type. A component the caller may not see (narrowed by `visibleTo`) is left out.
 */
export const StoredComponent = z
	.object({
		data: z.unknown(),
		version: z.number().int(),
		/** Null: whoever may open the entity. */
		visibleTo: z.array(z.string()).nullable(),
		updatedBy: z.string().nullable(),
		updatedAt: z.string(),
	})
	.meta({ id: "StoredComponent" });
export type StoredComponent = z.infer<typeof StoredComponent>;

export const StoredEntity = z
	.object({
		/** `<kind>:<id>`: also its entity key, for links, search and context. */
		id: z.string(),
		kind: z.string(),
		workspaceId: z.string().nullable(),
		/** `core` or the mod that registered the kind. */
		ownerMod: z.string(),
		/** Where it lives: `store`, or the adapter that shows a table of its own as an entity (`project`, `task`). */
		source: z.string(),
		createdBy: z.string().nullable(),
		createdAt: z.string(),
		components: z.record(z.string(), StoredComponent),
	})
	.meta({ id: "StoredEntity" });
export type StoredEntity = z.infer<typeof StoredEntity>;

export const StoredEntityList = z.object({ entities: z.array(StoredEntity), cursor: z.string().nullable() }).meta({ id: "StoredEntityList" });
export type StoredEntityList = z.infer<typeof StoredEntityList>;

/** A thing put into a place (a chart dropped in a doc or a chat): live, or a dated snapshot that stays as it was. */
export const EmbedStoredEntity = z
	.object({
		place: z.object({ key: z.string().min(1).max(700), label: z.string().max(300).optional() }),
		as: z.enum(["live", "snapshot"]),
	})
	.meta({ id: "EmbedStoredEntity" });
export type EmbedStoredEntity = z.infer<typeof EmbedStoredEntity>;

/** What the place shows: the thing itself (live) or its snapshot, and where the thing is used now. */
export const EmbeddedEntity = z
	.object({
		entity: StoredEntity,
		usedIn: z.array(z.object({ key: z.string(), label: z.string().optional(), as: z.enum(["live", "snapshot"]), snapshot: z.string().optional(), at: z.string() })),
	})
	.meta({ id: "EmbeddedEntity" });
export type EmbeddedEntity = z.infer<typeof EmbeddedEntity>;

const ComponentTypeName = z.string().regex(/^(?:[a-z][a-z0-9-]*\.)?[A-Z][A-Za-z0-9]*$/, "a component type: Title or <mod>.Title");

export const CreateStoredEntity = z
	.object({
		kind: z.string().regex(/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?$/, "a kind: task or <mod>.issue"),
		components: z.record(ComponentTypeName, z.unknown()).default({}),
	})
	.meta({ id: "CreateStoredEntity" });
export type CreateStoredEntity = z.infer<typeof CreateStoredEntity>;

export const SetStoredComponent = z
	.object({
		data: z.unknown(),
		/** The version the caller read; 0 for a component the entity does not have yet. Left out: last write wins. */
		version: z.number().int().min(0).optional(),
		/** Narrows who sees it (personal data); can never widen who may open the entity. */
		visibleTo: z.array(z.string()).max(200).nullable().optional(),
	})
	.meta({ id: "SetStoredComponent" });
export type SetStoredComponent = z.infer<typeof SetStoredComponent>;

export const ComponentTypeDto = z
	.object({ type: z.string(), ownerMod: z.string(), storage: z.string(), indexed: z.array(z.string()), about: z.string(), personal: z.boolean(), schema: z.unknown() })
	.meta({ id: "ComponentType" });
export type ComponentTypeDto = z.infer<typeof ComponentTypeDto>;

export const ComponentTypeList = z.object({ types: z.array(ComponentTypeDto) }).meta({ id: "ComponentTypeList" });
export type ComponentTypeList = z.infer<typeof ComponentTypeList>;
