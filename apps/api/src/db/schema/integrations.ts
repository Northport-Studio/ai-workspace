import type { IntegrationJobInput } from "@yard/shared/contract";
import { index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { workspace } from "./workspace.ts";

/**
 * One generation an outside service makes for a canvas (`lib/integrations/jobs.ts`). It holds no key and no
 * presigned URL: the key is resolved again on each call, and download links are asked for right before placing.
 */
export const integrationJob = pgTable(
	"integration_job",
	{
		id: id("ijb"),
		provider: text("provider").notNull(),
		type: text("type").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** The project whose canvas gets the result (its slug); null for the workspace canvas. */
		container: text("container"),
		sheet: text("sheet"),
		/** The block the result goes next to. */
		near: text("near"),
		state: text("state", { enum: ["queued", "running", "placing", "done", "failed"] }).notNull().default("queued"),
		/** The provider's id for the generation. */
		externalId: text("external_id"),
		prompt: text("prompt").notNull(),
		/** What was asked for besides the prompt, in Yard's words. */
		options: jsonb("options").$type<Omit<IntegrationJobInput, "type" | "prompt">>().notNull().default({}),
		/** The provider's ids for the uploaded inputs, so a retry does not upload them again. */
		inputs: jsonb("inputs").$type<Record<string, string>>().notNull().default({}),
		/** Paths in the canvas's directory, once placed. */
		files: jsonb("files").$type<string[]>().notNull().default([]),
		/** The placeholder block while it runs, then the placed blocks. */
		blockIds: jsonb("block_ids").$type<string[]>().notNull().default([]),
		error: text("error"),
		/** Whose key it runs on: the person's own, or the organization's. */
		keySource: text("key_source", { enum: ["account", "org"] }).notNull(),
		/** The agent turn that started it, for the per-turn cap; null when a person started it from the canvas. */
		turnId: text("turn_id"),
		attempts: integer("attempts").notNull().default(1),
		/** When the poller looks at it next. */
		pollAt: ts("poll_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("integration_job_ws_idx").on(t.workspaceId, t.createdAt), index("integration_job_state_idx").on(t.state, t.pollAt)],
);
