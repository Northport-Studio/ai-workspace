import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, real, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { runner } from "./runner.ts";

export const workspace = pgTable(
	"workspace",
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
		useGpu: boolean("use_gpu").notNull().default(false),
		/** "Docker inside containers": the boxes reach a Docker sidecar of this workspace's own (Sysbox, on runners that have it). */
		useDocker: boolean("use_docker").notNull().default(false),
		deleteWorktreesWhenDone: boolean("delete_worktrees_when_done").notNull().default(true),
		/** Automations (`lib/containers.ts` → `automate`): what Yard does by itself when a project's agent finishes a turn. */
		autoApproveSpec: boolean("auto_approve_spec").notNull().default(false),
		autoPush: boolean("auto_push").notNull().default(false),
		autoOpenPr: boolean("auto_open_pr").notNull().default(false),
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
		/** "Hide this guide" on the Quick start page; null shows it until every step is done. */
		quickStartHiddenAt: ts("quick_start_hidden_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("workspace_org_slug").on(t.orgId, t.slug), index("workspace_runner_idx").on(t.runnerId)],
);

export const workspaceMember = pgTable(
	"workspace_member",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["editor", "viewer"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

/**
 * A board: a named set of sheets, shown in the sidebar. Its sheets are its tabs. The `first` board of a workspace
 * holds the workspace canvas itself as its first tab (that sheet has no row); it cannot be deleted or restricted.
 * `restricted`: only workspace owners and the people in `canvas_board_member` may open it, every tab of it alike.
 */
export const canvasBoard = pgTable(
	"canvas_board",
	{
		id: id("brd"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Its icon in the sidebar, one of the contract's `BOARD_ICONS`; null is the default one. */
		icon: text("icon"),
		/** Order in the sidebar. */
		position: integer("position").notNull().default(0),
		first: boolean("first").notNull().default(false),
		access: text("access", { enum: ["workspace", "restricted"] }).notNull().default("workspace"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("canvas_board_workspace_idx").on(t.workspaceId, t.position), uniqueIndex("canvas_board_first_idx").on(t.workspaceId).where(sql`${t.first}`)],
);

/**
 * A sheet of a workspace canvas other than the first (the first is the workspace canvas itself and has no row). Its
 * blocks are a document of their own, `sheet:<workspaceId>:<id>`, kept on the runner under `~/sheets/<id>/`.
 * Who may open it is its own to say (`access`, with `canvas_sheet_member`): a doc lives in its sheet's document, so
 * restricting the sheet restricts the docs and canvas on it.
 */
export const canvasSheet = pgTable(
	"canvas_sheet",
	{
		id: id("sht"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** The board this sheet is a tab of. Null only until `ensureBoards` gives a sheet from before boards one of its own. */
		boardId: text("board_id").references(() => canvasBoard.id, { onDelete: "set null" }),
		name: text("name").notNull(),
		/** `restricted`: only workspace owners and the people in `canvas_sheet_member` may open it. */
		access: text("access", { enum: ["workspace", "restricted"] }).notNull().default("workspace"),
		/** Order of the tabs, after the first sheet. */
		position: integer("position").notNull().default(0),
		/**
		 * `investigation`: a tab an agent posts what it found onto, answering `question` in the chat `chatId` (a chat bound
		 * to this tab: `chat.sheet_id` with no `block_id`). `state` follows that chat's turns: `running` while one works,
		 * `finished` when it ended with blocks on the tab, `failed` (with `error`) when it did not. `blocksPosted`: the
		 * blocks on the tab when its last turn ended. All null for an ordinary tab. `canvas`: a free-form canvas given whole as
		 * context; it has none of the fields above.
		 */
		kind: text("kind", { enum: ["tab", "investigation", "canvas"] }).notNull().default("tab"),
		question: text("question"),
		chatId: text("chat_id"),
		state: text("state", { enum: ["running", "finished", "failed"] }),
		finishedAt: ts("finished_at"),
		error: text("error"),
		blocksPosted: integer("blocks_posted"),
		/**
		 * An investigation made since investigations answer in a doc: the doc of its board it writes the answer into
		 * (`DocMeta.id`). Such a row is the investigation's record, not a tab: it holds no blocks, and the board lists the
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

/** Who may open a restricted board, and whether they may change its tabs. */
export const canvasBoardMember = pgTable(
	"canvas_board_member",
	{
		boardId: text("board_id")
			.notNull()
			.references(() => canvasBoard.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["editor", "viewer"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.boardId, t.userId] })],
);

/** Who may open a restricted sheet (a canvas, or the tab holding docs), and whether they may change it. */
export const canvasSheetMember = pgTable(
	"canvas_sheet_member",
	{
		sheetId: text("sheet_id")
			.notNull()
			.references(() => canvasSheet.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["editor", "viewer"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.sheetId, t.userId] })],
);
