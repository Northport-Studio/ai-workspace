/**
 * The research library (wave 17, `.yard/sources/research/design.md`): the index the API keeps of research docs. The
 * doc itself (its Markdown) is an ordinary doc in the home project's files; these rows hold its place in the library
 * (layer, category, tags, trust), who it is shared with, its numbered sources, what it informed, and its examples.
 * Every table carries `org_id`: reads resolve org and project from the row (cross-tenant is a 404).
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { object } from "./object.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

export const RESEARCH_LAYER_VALUES = ["foundation", "topic", "deep"] as const;
export const RESEARCH_SCOPE_VALUES = ["project", "projects", "org"] as const;
export const RESEARCH_CONFIDENCE_VALUES = ["low", "medium", "high"] as const;
export const RESEARCH_SOURCE_KIND_VALUES = ["web", "paper", "doc", "repo", "file", "other"] as const;
export const RESEARCH_EXAMPLE_STATUS_VALUES = ["building", "ready", "failed"] as const;

export const research = pgTable(
	"research",
	{
		id: id("res"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Where the files live: the org research library project for org-level research. */
		homeProjectId: text("home_project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		/** The project tag kept when it moved to org level. */
		madeInProjectId: text("made_in_project_id").references(() => project.id, { onDelete: "set null" }),
		/** The doc in the home project (`doc_…`). */
		docId: text("doc_id").notNull(),
		objectId: text("object_id").references(() => object.id, { onDelete: "set null" }),
		title: text("title").notNull(),
		summary: text("summary"),
		layer: text("layer", { enum: RESEARCH_LAYER_VALUES }).notNull(),
		/** A slash path: `Rendering/Shadows`. */
		category: text("category").notNull(),
		tags: text("tags")
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		scope: text("scope", { enum: RESEARCH_SCOPE_VALUES }).notNull().default("project"),
		version: integer("version").notNull().default(1),
		confidence: text("confidence", { enum: RESEARCH_CONFIDENCE_VALUES }),
		lastCheckedAt: ts("last_checked_at"),
		/** Null: no keep-fresh. */
		refreshDays: integer("refresh_days"),
		reviewerId: text("reviewer_id").references(() => user.id, { onDelete: "set null" }),
		agentsCanCite: boolean("agents_can_cite").notNull().default(true),
		/** A user id, or an agent's name. */
		madeBy: text("made_by"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("research_org_idx").on(t.orgId, t.scope), index("research_home_idx").on(t.homeProjectId), index("research_doc_idx").on(t.homeProjectId, t.docId)],
);
export type ResearchRow = typeof research.$inferSelect;

/** A project the research is shared with (scope `projects`). */
export const researchShare = pgTable(
	"research_share",
	{
		researchId: text("research_id")
			.notNull()
			.references(() => research.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		versionMode: text("version_mode", { enum: ["latest", "pinned"] }).notNull().default("latest"),
		pinnedVersion: integer("pinned_version"),
		canEdit: boolean("can_edit").notNull().default(false),
		addedAt: ts("added_at").notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.researchId, t.projectId] }), index("research_share_project_idx").on(t.projectId)],
);

/** A numbered citation of a research doc (`[n]` in its Markdown). */
export const researchSource = pgTable(
	"research_source",
	{
		researchId: text("research_id")
			.notNull()
			.references(() => research.id, { onDelete: "cascade" }),
		n: integer("n").notNull(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		url: text("url"),
		kind: text("kind", { enum: RESEARCH_SOURCE_KIND_VALUES }).notNull(),
		accessedAt: ts("accessed_at"),
	},
	(t) => [primaryKey({ columns: [t.researchId, t.n] })],
);

/** A run, item or file that research informed. */
export const researchUse = pgTable(
	"research_use",
	{
		id: id("rus"),
		researchId: text("research_id")
			.notNull()
			.references(() => research.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		/** The agent run or turn that used it. */
		runId: text("run_id"),
		/** The item or file it informed. */
		objectId: text("object_id").references(() => object.id, { onDelete: "set null" }),
		version: integer("version").notNull(),
		at: ts("at").notNull().defaultNow(),
	},
	(t) => [index("research_use_research_idx").on(t.researchId, t.at.desc()), index("research_use_project_idx").on(t.projectId)],
);

/** An example object (kind `example`, a `.yexample` bundle) linked to research. */
export const researchExample = pgTable(
	"research_example",
	{
		id: id("rex"),
		researchId: text("research_id")
			.notNull()
			.references(() => research.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** The project whose home holds the bundle (the research's home when it was made). */
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		objectId: text("object_id").references(() => object.id, { onDelete: "set null" }),
		/** scene, model, animation, material, shader, web, test, other, or a mod's. */
		kind: text("kind").notNull(),
		title: text("title").notNull(),
		/** The bundle in the project home: `.yard/research/examples/<slug>.yexample`. */
		path: text("path").notNull(),
		status: text("status", { enum: RESEARCH_EXAMPLE_STATUS_VALUES }).notNull().default("building"),
		madeBy: text("made_by"),
		createdAt: createdAt(),
	},
	(t) => [index("research_example_research_idx").on(t.researchId)],
);
