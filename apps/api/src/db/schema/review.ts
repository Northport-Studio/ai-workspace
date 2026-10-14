/**
 * Review digests of a project's repositories and each reviewer's read ticks. A digest is computed on the runner for
 * one head of one checkout (`review.digest`) and kept per `(base, headSha)`: a new head computes a new one, an old head
 * reads the row it has. A tick holds only while its `contentHash` equals the change's hash in the digest shown, so a
 * later commit that changes what was read clears it without anyone touching the row.
 */
import type { ReviewDigest, ReviewExplanations } from "@yard/shared/contract";
import { index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { repo } from "./github.ts";
import { user } from "./auth.ts";

export const reviewDigest = pgTable(
	"review_digest",
	{
		id: id("rvd"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		/** The base ref the merge base was taken against (`origin/main`). */
		base: text("base").notNull(),
		/** The merge base, once computed. */
		baseSha: text("base_sha"),
		headSha: text("head_sha").notNull(),
		status: text("status", { enum: ["pending", "ready", "failed"] }).notNull().default("pending"),
		digest: jsonb("digest").$type<ReviewDigest>(),
		/** The agent's words, written after the digest; null until then or when the agent failed. */
		explanations: jsonb("explanations").$type<ReviewExplanations>(),
		explanationStatus: text("explanation_status", { enum: ["none", "queued", "ready", "failed"] }).notNull().default("none"),
		/** The chat queue item that asked the project's agent for the explanations: its turn's reply is read for them. */
		explanationItemId: text("explanation_item_id"),
		error: text("error"),
		computedAt: ts("computed_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("review_digest_head_idx").on(t.containerId, t.repoId, t.base, t.headSha), index("review_digest_repo_idx").on(t.containerId, t.repoId)],
);

export const reviewRead = pgTable(
	"review_read",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		changeId: text("change_id").notNull(),
		/** The change's hash when it was read: the tick holds while the change still has it. */
		contentHash: text("content_hash").notNull(),
		readAt: ts("read_at").notNull().defaultNow(),
	},
	(t) => [uniqueIndex("review_read_change_idx").on(t.userId, t.containerId, t.repoId, t.changeId)],
);
