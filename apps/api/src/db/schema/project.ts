import type { AskBefore, ProjectColour, ProjectRunSettings } from "@yard/shared/contract";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, index, integer, jsonb, pgTable, primaryKey, real, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { runner } from "./machine.ts";

/**
 * A project: what was a workspace, the same row under a new table name (plan D, DM6; ids keep `ws_`). The column names
 * stay (`workspace_id` everywhere refers here); the contract calls it `projectId`. `workspace` below is the same table.
 */
export const project = pgTable(
	"project",
	{
		/** The bucket this workspace's files sync to; null on instances without a registry entry for it yet. */
		storageBucketId: text("storage_bucket_id"),
		id: id("ws"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** The runner that hosts this workspace's files and containers. */
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		slug: text("slug").notNull(),
		name: text("name").notNull(),
		status: text("status", { enum: ["provisioning", "ready", "error", "archived"] }).notNull().default("provisioning"),
		error: text("error"),
		/** What every member of the org gets here unless a `workspace_member` row says otherwise. */
		orgAccess: text("org_access", { enum: ["edit", "view", "none"] }).notNull().default("edit"),
		defaultAgent: text("default_agent"),
		defaultModel: text("default_model"),
		defaultEffort: text("default_effort"),
		/** At the end of a rule's list, with everyone out of usage: `ask` holds the message until a person chooses, `wait` starts it by itself at the reset. */
		crewNoOneLeft: text("crew_no_one_left", { enum: ["ask", "wait"] }).notNull().default("ask"),
		agentsMayMessage: boolean("agents_may_message").notNull().default(true),
		/** On: every agent edit to a doc waits for Accept. Off: edits asked for (the doc's chat, or the doc named) apply at once. A doc's `agentEdits` overrides it. */
		askBeforeAgentDocEdits: boolean("ask_before_agent_doc_edits").notNull().default(false),
		/** An agent's change to a mod (`drafts.ts`): `review` waits as a draft for a person; `apply` is approved at once when nothing in it needs an admin. */
		modAiChanges: text("mod_ai_changes", { enum: ["review", "apply"] }).notNull().default("review"),
		/** How many agent-to-agent messages a chat runs after a person's last message. */
		agentTurnLimit: integer("agent_turn_limit").notNull().default(4),
		/** Children at once per turn. */
		delegateMaxChildren: integer("delegate_max_children").notNull().default(5),
		/** 1: a child cannot delegate. */
		delegateMaxDepth: integer("delegate_max_depth").notNull().default(1),
		/** "Ask before": what agents stop and ask about on every project (a goal's own list adds to it). With `merge`, nothing merges a project but a person. */
		askBefore: jsonb("ask_before")
			.$type<AskBefore[]>()
			.notNull()
			.default(sql`'[{"kind":"delete-data","label":"Deleting data"},{"kind":"secrets","label":"New secrets"},{"kind":"merge","label":"Merging to main"}]'::jsonb`),
		/** "Who reviews": a `workspace_agent` of this workspace that reads each changed diff (no foreign key: that table refers to this one). Null: nobody. */
		reviewerAgentId: text("reviewer_agent_id"),
		/** "Checkout": what a new project gets for each repository. `direct`: the repository's own checkout in `repos/<repo>`, no worktree. */
		checkoutMode: text("checkout_mode", { enum: ["worktree", "direct"] }).notNull().default("worktree"),
		useGpu: boolean("use_gpu").notNull().default(false),
		/** "Docker inside containers": the boxes reach a Docker sidecar of this workspace's own (Sysbox, on runners that have it). */
		useDocker: boolean("use_docker").notNull().default(false),
		/** The boxes get the runner's `/dev/kvm`, so an Android emulator runs in them (on runners whose machine has KVM). */
		useKvm: boolean("use_kvm").notNull().default(false),
		deleteWorktreesWhenDone: boolean("delete_worktrees_when_done").notNull().default(true),
		/**
		 * Closed projects are deleted for good this many days after they were closed (`Containers.sweepRetention`). Null:
		 * kept until someone deletes them. New workspaces start at 3; workspaces from before the setting keep theirs (null).
		 */
		closedProjectRetentionDays: integer("closed_project_retention_days").$defaultFn(() => 3),
		/** Automations (`lib/containers.ts` → `automate`): what Yard does by itself when a project's agent finishes a turn. */
		autoApproveSpec: boolean("auto_approve_spec").notNull().default(false),
		autoPush: boolean("auto_push").notNull().default(false),
		autoOpenPr: boolean("auto_open_pr").notNull().default(false),
		/** "Edit only with own GitHub access" for repositories that do not say (`project_repo.edit_requires_own_access`, DM37). */
		editRequiresOwnAccess: boolean("edit_requires_own_access").notNull().default(false),
		/** Pull requests Yard opens say where they come from: the project's link, the agent's summary from the chat and the spec. Off: only the change itself. */
		prProjectContext: boolean("pr_project_context").notNull().default(false),
		/** A chat whose turn was cut off by its runner going offline carries on by itself when the runner is back. */
		autoResume: boolean("auto_resume").notNull().default(true),
		/** How far its agents go to verify their work (`VerificationDepth`), told to them in their prompt. */
		verificationDepth: text("verification_depth", { enum: ["quick", "standard", "thorough"] }).notNull().default("standard"),
		/** The merge queue (`lib/merge-queue.ts`) waits for every CI check of a pull request to pass before it merges it. */
		mergeQueueWaitForChecks: boolean("merge_queue_wait_for_checks").notNull().default(false),
		/** The merge queue is paused (by whom): nothing in it moves on until someone resumes it. Survives restarts. */
		mergeQueuePausedAt: ts("merge_queue_paused_at"),
		mergeQueuePausedBy: text("merge_queue_paused_by").references(() => user.id, { onDelete: "set null" }),
		/** What each of this workspace's containers may use at most. Null: no limit. */
		limitCpus: real("limit_cpus"),
		limitMemoryMb: integer("limit_memory_mb"),
		/** How far a check run (`yard run --memory`) may raise a box's memory limit, at least `limitMemoryMb`. Null: off. */
		checkMemoryMb: integer("check_memory_mb"),
		/** Each container's `/dev/shm` in MB. Null: 1 GB, at most half the memory limit (`effectiveLimits`). */
		shmMb: integer("shm_mb"),
		/** Every canvas commit is pushed here (an https git remote). */
		historyRemote: text("history_remote"),
		/** The runner this workspace's apps run on; null: its own runner if it hosts, else one of the org's (docs/hosting.md). */
		appsRunnerId: text("apps_runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** The domain this workspace's apps get their addresses under: one of the hosting runner's, or the public edge's. Null: the runner's default. */
		appsDomain: text("apps_domain"),
		/** Who can open a project preview started from now on, where its app's config does not say: the team (signed in), or anyone with the link. */
		appsPreviewVisibility: text("apps_preview_visibility", { enum: ["team", "public"] }).notNull().default("team"),
		/** A small picture for the workspace (`data:image/…;base64,…`, at most 128 KB); null shows its initials. */
		logo: text("logo"),
		/** Where the logo came from: a repository's owner on GitHub, an upload, or a file of the workspace. */
		logoSource: text("logo_source", { enum: ["github", "upload", "file"] }),
		/** The repository (`owner/name`) or workspace path it came from. */
		logoRef: text("logo_ref"),
		/** Reported by the runner, for workspace cards. */
		blockCount: integer("block_count").notNull().default(0),
		head: text("head"),
		lastSyncedAt: ts("last_synced_at"),
		archivedAt: ts("archived_at"),
		/** When pins naming its merged board tabs were pointed at its own document (`repairPins` in `lib/docs-merge.ts`); null: not yet. */
		pinsRepointedAt: ts("pins_repointed_at"),
		/** "Hide this guide" on the Quick start page; null shows it until every step is done. */
		quickStartHiddenAt: ts("quick_start_hidden_at"),
		/**
		 * The project's key, `SHED` in `SHED-41`: 2–6 upper-case letters (a digit may end it), unique in the org
		 * (`lib/project-key.ts`). Null only until the `project-key` job gave an older project one; NOT NULL in DM44.
		 */
		key: text("key"),
		/**
		 * What kind of project this is when it is not an ordinary one: `library` is the org's research library project
		 * (wave 17, one per org, made on first use), hidden from project lists, the switcher and counts. Null: ordinary.
		 */
		kind: text("kind", { enum: ["library"] }),
		colour: text("colour").$type<ProjectColour>().notNull().default("blue"),
		/** Its place among the org's project cards (O2, dragged on the org home); ties go by `created_at`. */
		position: integer("position").notNull().default(0),
		/** The last item number issued (`KEY-n`); started at the highest task number. */
		itemSeq: integer("item_seq").notNull().default(0),
		/** 2 once the runner moved the project's folder to the new layout (DM17). */
		layoutVersion: integer("layout_version").notNull().default(1),
		/** A move to the new layout in progress (`MigrationBanner`): editing is paused unless `live`. */
		migrationState: text("migration_state", { enum: ["live", "pausing", "paused", "moving", "failed"] }).notNull().default("live"),
		/** `yard.toml` `[runs]` as the runner parsed it (DM35; O29 fills it). Null: the org's run settings apply. */
		runs: jsonb("runs").$type<ProjectRunSettings>(),
		/** The template it was made from (O4); null: blank, or made before templates. */
		templateId: text("template_id").references((): AnyPgColumn => projectTemplate.id, { onDelete: "set null" }),
		/** The parts it was made with (New project → Parts); every part for projects from before. */
		parts: text("parts").array().notNull().default(sql`'{items,docs,files,prototypes,channel,automations,app,photos}'::text[]`),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("workspace_org_slug").on(t.orgId, t.slug), index("workspace_runner_idx").on(t.runnerId), unique("project_org_key").on(t.orgId, t.key)],
);
/** @deprecated The old name of `project` (same table), until DM44. @alias */
export const workspace = project;

/** A repository a template asks for: a new one, a fork of `url`, or a worktree of one the org has. */
export type ProjectTemplateRepo = { kind: "new" | "fork" | "worktree"; name?: string; url?: string; base?: string };

/**
 * What a new project starts with (plan O, O4): its parts, repositories, seed automations and seed items. `org_id` null:
 * a built-in (`lib/project-templates.ts` keeps those rows in step with the code); else an org's own, made with "Save as
 * template".
 */
export const projectTemplate = pgTable(
	"project_template",
	{
		id: id("ptp"),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		slug: text("slug").notNull(),
		name: text("name").notNull(),
		description: text("description").notNull().default(""),
		parts: text("parts").array().notNull(),
		repos: jsonb("repos").$type<ProjectTemplateRepo[]>().notNull().default([]),
		/** `flow.yaml` seeds (plan A, automations). */
		automations: jsonb("automations").$type<{ name: string; flow: string }[]>().notNull().default([]),
		/** Seed items (plan W, items). */
		items: jsonb("items").$type<{ title: string; kind?: string; body?: string }[]>().notNull().default([]),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("project_template_org_slug").on(t.orgId, t.slug).nullsNotDistinct()],
);

/** The org of a project, as a value for an insert: rows that gained `org_id` (plan D, DM9) take it from their project. */
export const projectOrgId = (projectId: string) => sql<string>`(select "org_id" from "project" where "id" = ${projectId})`;

/** Who may open a project beyond what `org_access` gives: renamed from `workspace_member`, same columns. */
export const projectMember = pgTable(
	"project_member",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["editor", "viewer"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);
/** @deprecated The old name of `projectMember` (same table), until DM44. @alias */
export const workspaceMember = projectMember;

/** A project's earlier keys: `OLD-12` keeps resolving after the key was changed (`lib/project-key.ts`). */
export const projectKeyHistory = pgTable(
	"project_key_history",
	{
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		/** When it stopped being the project's key. */
		until: ts("until").notNull(),
	},
	(t) => [primaryKey({ columns: [t.projectId, t.key] }), index("project_key_history_org_key_idx").on(t.orgId, t.key)],
);

/**
 * A canvas of a workspace, or another document beside the workspace's own (`ws:<workspaceId>`, which holds the
 * workspace's docs and library and has no row). Its blocks are a document of their own, `sheet:<workspaceId>:<id>`,
 * kept on the runner under `~/sheets/<id>/`. Who may open it is its own to say (`access`, with `canvas_sheet_member`).
 */
export const canvasSheet = pgTable(
	"canvas_sheet",
	{
		id: id("sht"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Order in the workspace's lists. */
		position: integer("position").notNull().default(0),
		/**
		 * `canvas`: an extra canvas (the removed "Sheets" feature). Unused: no code makes one any more, and every read
		 * leaves them out (`sheetAccess`, `visibleSheets`); the rows stay, pending a migration that drops them. Always pass
		 * `kind` when inserting, since the default is still `canvas`. `tab`: a document of docs
		 * kept apart from the workspace's own, because it was a board's (or restricted, before restrictions went), still to be merged into the
		 * workspace's (`lib/docs-merge.ts`). `investigation`: a tab an agent posts what it found onto, answering `question` in the chat `chatId` (a chat bound
		 * to this tab: `chat.sheet_id` with no `block_id`). `state` follows that chat's turns: `running` while one works,
		 * `finished` when it ended with blocks on the tab, `failed` (with `error`) when it did not. `blocksPosted`: the
		 * blocks on the tab when its last turn ended.
		 */
		kind: text("kind", { enum: ["tab", "investigation", "canvas"] }).notNull().default("canvas"),
		question: text("question"),
		chatId: text("chat_id"),
		state: text("state", { enum: ["running", "finished", "failed"] }),
		finishedAt: ts("finished_at"),
		error: text("error"),
		blocksPosted: integer("blocks_posted"),
		/**
		 * An investigation made since investigations answer in a doc: the doc of the workspace it writes the answer into
		 * (`DocMeta.id`). Such a row is the investigation's record, not a tab: it holds no blocks, and the docs list the
		 * doc instead. Null for an investigation from before, which posts to its own tab, and for every other sheet.
		 */
		docId: text("doc_id"),
		/** The repositories an investigation with a doc reads (`repo.id`): a tab kept them as repository blocks. */
		repoIds: jsonb("repo_ids").$type<string[]>(),
		/** The first lines of its doc's Answer section when its last turn ended, for the lists; null before. */
		answer: text("answer"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("canvas_sheet_workspace_idx").on(t.workspaceId, t.position)],
);

