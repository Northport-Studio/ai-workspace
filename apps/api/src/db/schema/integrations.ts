import type { IntegrationBundle } from "@yard/shared/objects";
import { index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { chat } from "./agent.ts";
import { user } from "./auth.ts";
import { loginVaultEntry } from "./automations.ts";
import { object } from "./object.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";
import { run } from "./runs.ts";

/**
 * Integrations built by agents (plan A, A64): one row per `.yard/integrations/<name>/` folder (`integration.yaml`,
 * `script.ts`, `tests/`). The folder is the truth; this row is what the list shows without the runner: the prompt it was
 * built from, its version, how its tests did, and the chat an agent builds it in. Secret values are never here, only
 * the names the integration's manifest lists.
 */
export const integration = pgTable(
	"integration",
	{
		objectId: text("object_id")
			.primaryKey()
			.references(() => object.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** The project whose home holds the folder and whose box builds and tests it. */
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		title: text("title").notNull(),
		/** 0 until a build left a valid `integration.yaml`. */
		version: integer("version").notNull().default(0),
		prompt: text("prompt").notNull(),
		madeByRun: text("made_by_run").references(() => run.id, { onDelete: "set null" }),
		/** The chat its agent works in (made on the first build). */
		chatId: text("chat_id").references(() => chat.id, { onDelete: "set null" }),
		/** `building` while an agent turn writes it; `failed` keeps why in `build_error`. */
		buildState: text("build_state", { enum: ["idle", "building", "failed"] }).notNull().default("idle"),
		buildError: text("build_error"),
		testsTotal: integer("tests_total").notNull().default(0),
		testsPassed: integer("tests_passed").notNull().default(0),
		testsFlaky: integer("tests_flaky").notNull().default(0),
		testsState: text("tests_state", { enum: ["passing", "failing", "flaky", "writing", "untested"] }).notNull().default("writing"),
		/** The end of the last test run's output (no secret is passed to tests). */
		testsLog: text("tests_log"),
		testedAt: ts("tested_at"),
		loginId: text("login_id").references(() => loginVaultEntry.id, { onDelete: "set null" }),
		/** `integration.yaml` as last read and checked. */
		spec: jsonb("spec").$type<IntegrationBundle | null>(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("integration_org_name").on(t.orgId, t.name), index("integration_project_idx").on(t.projectId), index("integration_chat_idx").on(t.chatId)],
);

/** Each version a build left (its `integration.yaml`, checked) and how its tests did then. */
export const integrationVersion = pgTable(
	"integration_version",
	{
		id: id("itv"),
		objectId: text("object_id")
			.notNull()
			.references(() => integration.objectId, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		spec: jsonb("spec").$type<IntegrationBundle>().notNull(),
		prompt: text("prompt").notNull(),
		testsTotal: integer("tests_total"),
		testsPassed: integer("tests_passed"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("integration_version_number").on(t.objectId, t.number)],
);
