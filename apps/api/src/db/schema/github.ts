import { boolean, index, integer, pgTable, primaryKey, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { workspace } from "./project.ts";

/** The GitHub App installed on a GitHub account, linked to one Yard organization. */
export const githubInstallation = pgTable(
	"github_installation",
	{
		id: id("ghi"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		installationId: integer("installation_id").notNull().unique(),
		accountLogin: text("account_login").notNull(),
		accountType: text("account_type").notNull().default("Organization"),
		suspendedAt: ts("suspended_at"),
		createdAt: createdAt(),
	},
	(t) => [index("github_installation_org_idx").on(t.orgId)],
);

/** Who a Yard user is on GitHub. Their tokens are sealed in `secret` (scope user, name `github`). */
export const githubIdentity = pgTable("github_identity", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	kind: text("kind", { enum: ["app", "pat"] }).notNull(),
	githubId: integer("github_id").notNull().unique("github_identity_github_id_unique"),
	login: text("login").notNull(),
	name: text("name"),
	/** Git author email for this person's commits. */
	email: text("email").notNull(),
	updatedAt: updatedAt(),
});

/**
 * One of a person's GitHub accounts (plan D, DM36): several per person, one `is_default`. Replaces `github_identity`
 * (one per person), whose rows were copied here with `secret_name = 'github'` so the sealed token row stays where it
 * is (its name is in its AAD); new connections seal theirs as `github:<ghc_id>`.
 */
export const githubConnection = pgTable(
	"github_connection",
	{
		id: id("ghc"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["app", "pat"] }).notNull(),
		githubId: integer("github_id").notNull(),
		login: text("login").notNull(),
		name: text("name"),
		email: text("email").notNull(),
		isDefault: boolean("is_default").notNull().default(false),
		/** A name the person gave it ("Work", "Client X"); null shows the login. */
		label: text("label"),
		/** The sealed row's name (user scope): `github` for connections copied from `github_identity`, else `github:<id>`. */
		secretName: text("secret_name").notNull(),
		expiresAt: ts("expires_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("github_connection_user_github").on(t.userId, t.githubId), index("github_connection_user_idx").on(t.userId)],
);

export const repo = pgTable(
	"repo",
	{
		id: id("rpo"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Directory name under `~/repos`; unique within the org. */
		slug: text("slug").notNull(),
		fullName: text("full_name").notNull(),
		cloneUrl: text("clone_url").notNull(),
		description: text("description"),
		private: boolean("private").notNull().default(true),
		defaultBranch: text("default_branch").notNull().default("main"),
		/** The repository this one is a fork of (GitHub's `parent`), as `owner/name`. Null: not a fork. */
		parent: text("parent"),
		/**
		 * A fork's pull requests open on `parent` (a contribution: the branch is pushed to the fork, the pull request is
		 * `<fork owner>:<branch>` into the parent), not on the fork itself. Means nothing without `parent`.
		 */
		pullsToParent: boolean("pulls_to_parent").notNull().default(true),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		/** The GitHub connection or org App installation it was added through (DM37); both null for rows from before. */
		addedViaConnectionId: text("added_via_connection_id").references(() => githubConnection.id, { onDelete: "set null" }),
		addedViaInstallationId: text("added_via_installation_id").references(() => githubInstallation.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("repo_org_full_name").on(t.orgId, t.fullName), unique("repo_org_slug").on(t.orgId, t.slug)],
);

/** A repository in a project: what was `workspace_repo`, the same rows under a new table name (plan D, DM37). */
export const projectRepo = pgTable(
	"project_repo",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		status: text("status", { enum: ["cloning", "ready", "error"] }).notNull().default("cloning"),
		error: text("error"),
		head: text("head"),
		/** The branch this workspace reads the repository at and starts projects from. Null: the repository's default. */
		branch: text("branch"),
		/** A clone or fetch is running since then. */
		syncingAt: ts("syncing_at"),
		/** The last clone or fetch ended then, however it went. */
		checkedAt: ts("checked_at"),
		/** Since when `error` has been the outcome: kept while later attempts fail the same way. */
		errorAt: ts("error_at"),
		/** Whose GitHub access the last clone or fetch used; a retry nobody asked for (the runner is back) uses it again. */
		syncedBy: text("synced_by").references(() => user.id, { onDelete: "set null" }),
		/** A reference repository: never checked out as a worktree, written to or pushed from this workspace. */
		readOnly: boolean("read_only").notNull().default(false),
		/** The one project (`container`) holding this clone directly. No foreign key (that table refers to this one's); cleared when it closes. */
		directContainerId: text("direct_container_id"),
		/** Whose GitHub connection agents push as (DM37). Null: the pusher's own, else the org's App installation. */
		connectionId: text("connection_id").references(() => githubConnection.id, { onDelete: "set null" }),
		/** `edit`; `read_only` (a reference, pulled daily; kept equal to `read_only`); `contribute`: pushed to `fork_full_name`, pull requests upstream. */
		mode: text("mode", { enum: ["edit", "read_only", "contribute"] }).notNull().default("edit"),
		/** The fork pushes go to, in contribute mode (`owner/name`). */
		forkFullName: text("fork_full_name"),
		/** Only people whose own GitHub connection can write it may make an agent push. Null: the project's default. */
		editRequiresOwnAccess: boolean("edit_requires_own_access"),
		/** The project's main repository. */
		isMain: boolean("is_main").notNull().default(false),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.repoId] })],
);
/** @deprecated Use `projectRepo`. @alias */
export const workspaceRepo = projectRepo;

/** A member without GitHub write access asking a project's owners for it (DM37: "Ask for access"). */
export const repoAccessRequest = pgTable(
	"repo_access_request",
	{
		id: id("rar"),
		projectId: text("project_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		state: text("state", { enum: ["open", "granted", "dismissed"] }).notNull().default("open"),
		/** Last time an owner pressed Remind. */
		remindedAt: ts("reminded_at"),
		resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
		resolvedAt: ts("resolved_at"),
		createdAt: createdAt(),
	},
	(t) => [unique("repo_access_request_once").on(t.projectId, t.repoId, t.userId), index("repo_access_request_project_idx").on(t.projectId, t.state)],
);
