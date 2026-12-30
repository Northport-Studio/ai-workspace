import { index, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id } from "./_columns.ts";
import { org } from "./org.ts";

/** The old identifiers an alias may stand for (plan D, DM4). */
export const ALIAS_KINDS = ["workspace_slug", "project_key", "container_slug", "task_number", "task_id", "container_id", "conversation_id", "doc_path", "sheet_id", "runner_slug", "branch", "action_slug", "prototype_slug", "goal_id", "item_number"] as const;
export type AliasKind = (typeof ALIAS_KINDS)[number];

/**
 * An old identifier that still resolves to what it became: a workspace slug to its project, `T-42` to its item, a
 * merged DM's id to the org DM. Resolution (`lib/aliases.ts`): a current identifier always wins over an alias, and of
 * aliases the newest (`addAliases` replaces an older one for the same value).
 */
export const alias = pgTable(
	"alias",
	{
		id: id("als"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		kind: text("kind").$type<AliasKind>().notNull(),
		/** The project for slugs and numbers; null for an org-wide identifier. */
		scopeId: text("scope_id"),
		oldValue: text("old_value").notNull(),
		targetKind: text("target_kind").notNull(),
		targetId: text("target_id").notNull(),
		/** The new relative path, when the old identifier was a path. */
		targetPath: text("target_path"),
		createdAt: createdAt(),
	},
	(t) => [unique("alias_old_value").on(t.orgId, t.kind, t.scopeId, t.oldValue).nullsNotDistinct(), index("alias_target_idx").on(t.targetKind, t.targetId)],
);
