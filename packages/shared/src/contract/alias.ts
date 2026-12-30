import { z } from "zod";

/** The kinds of old identifier that still resolve after the model change (plan D, DM4). */
export const AliasKind = z
	.enum(["workspace_slug", "project_key", "container_slug", "task_number", "task_id", "container_id", "conversation_id", "doc_path", "sheet_id", "runner_slug", "branch", "action_slug", "prototype_slug"])
	.meta({ id: "AliasKind" });
export type AliasKind = z.infer<typeof AliasKind>;

/** What an old or current identifier stands for now, and where it opens. */
export const ResolvedAlias = z
	.object({
		target: z.object({
			kind: z.string(),
			id: z.string(),
			/** The new relative path, when the identifier was a path. */
			path: z.string().nullable(),
		}),
		/** Where the web opens it; null when it has no page of its own. */
		href: z.string().nullable(),
		/**
		 * Its name in the new addresses (DM40): a project's key (`ACME`), or an item's `KEY-n` for a project container
		 * or a task that became an item. Null when it has none yet (a project without a key, an item not made yet).
		 */
		ref: z.string().nullable().optional(),
	})
	.meta({ id: "ResolvedAlias" });
export type ResolvedAlias = z.infer<typeof ResolvedAlias>;
