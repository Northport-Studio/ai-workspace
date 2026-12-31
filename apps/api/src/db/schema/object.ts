import { index, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

/**
 * What an object can be (plan D, DM14): the entity kinds (`@yard/shared/entity`), with `item` for what were
 * containers (`project:`) and tasks (`task:`), plus the new model's own. A mod's kind (`<mod>.<name>`) is one too.
 */
export const OBJECT_KINDS = ["item", "doc", "repo", "person", "agent", "machine", "automation", "app", "run", "message", "comment", "block", "cycle", "conversation", "file", "prototype", "research", "canvas", "album", "photo", "example"] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number] | (string & {});

export const OBJECT_LINK_RELATIONS = ["mentions", "references", "attached", "started_from", "blocks", "relates", "duplicate_of", "child_of", "made_by"] as const;
export type ObjectLinkRelation = (typeof OBJECT_LINK_RELATIONS)[number];

/**
 * One row per thing a link can point at, so links and backlinks have one shape whatever the thing is (DM14). `ref_id`
 * is the thing's own id (`itm_…`, `usr_…`) or, for things that live on the runner, its path or key (a doc's
 * `docs/plan.md`); `(kind, ref_id)` is unique within the org.
 */
export const object = pgTable(
	"object",
	{
		id: id("obj"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Null for org-wide things (a person, an agent, a machine). */
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		kind: text("kind").$type<ObjectKind>().notNull(),
		refId: text("ref_id").notNull(),
		/** The file path, for things that are files in the project home. */
		path: text("path"),
		title: text("title"),
		icon: text("icon"),
		updatedAt: updatedAt(),
		/** The thing is gone; links to it stay, shown as gone. */
		deletedAt: ts("deleted_at"),
		/** Put away but kept (an archived doc, research moved to the org): left out of lists and counts, still opens by link. */
		archivedAt: ts("archived_at"),
		createdAt: createdAt(),
	},
	(t) => [unique("object_kind_ref").on(t.orgId, t.kind, t.refId), index("object_project_idx").on(t.projectId, t.kind)],
);

/**
 * A link between two objects: `[[kind:target]](label)` in a body (`mentions`/`references`, with `origin` the text it
 * is in), an attachment, what an item was started from, or a typed relation a person set (`blocks`, `relates`…).
 * Backlinks read `to_object_id`.
 */
export const objectLink = pgTable(
	"object_link",
	{
		id: id("lnk"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		fromObjectId: text("from_object_id")
			.notNull()
			.references(() => object.id, { onDelete: "cascade" }),
		toObjectId: text("to_object_id")
			.notNull()
			.references(() => object.id, { onDelete: "cascade" }),
		relation: text("relation").$type<ObjectLinkRelation>().notNull(),
		/** The object whose text holds the reference (a comment, a block); null when a person or the system made it. */
		originObjectId: text("origin_object_id").references(() => object.id, { onDelete: "cascade" }),
		/** Where in the origin it is (a heading, a line), when known. */
		anchor: jsonb("anchor").$type<{ v: number } & Record<string, unknown>>(),
		quote: text("quote"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [
		unique("object_link_unique").on(t.fromObjectId, t.toObjectId, t.relation, t.originObjectId).nullsNotDistinct(),
		index("object_link_to_idx").on(t.toObjectId),
		index("object_link_origin_idx").on(t.originObjectId),
	],
);
