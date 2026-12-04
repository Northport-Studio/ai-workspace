/**
 * Apps in projects (docs/hosting.md): the config layers, what a project's Apps
 * tab shows, env values and the data browser.
 */
import { z } from "zod";
import { AppLogLine, AppName, AppSecretProposal, AppSpec, DbRows, DbTable, HostedInstanceState } from "../protocol/hosting.ts";
import { isGitBranchName } from "../git-ref.ts";
import { SealedSecret } from "./vault.ts";

export { AppName, AppSecretProposal, AppSpec, DbRows, DbTable };

/** Where an app's config comes from. A lower layer replaces an app of a higher one as a whole. */
export const AppConfigLayer = z.enum(["org", "workspace", "project"]).meta({ id: "AppConfigLayer" });
export type AppConfigLayer = z.infer<typeof AppConfigLayer>;

/** One stored app config, as the API shows it. */
export const AppConfig = z
	.object({
		id: z.string(),
		layer: AppConfigLayer,
		repo: z.string(),
		repoId: z.string(),
		name: AppName,
		spec: AppSpec,
		disabled: z.boolean(),
		updatedBy: z.string().nullable(),
		updatedAt: z.string(),
	})
	.meta({ id: "AppConfig" });
export type AppConfig = z.infer<typeof AppConfig>;

export const PutAppConfigBody = z.object({ spec: AppSpec }).meta({ id: "PutAppConfigBody" });

/**
 * `domain`: under the runner's own verified domain; `edge`: a free name on the public edge (yrd.sh). `link`: anyone
 * with the link, at an unguessable address.
 */
export const AppUrl = z.object({ port: z.string(), url: z.string(), visibility: z.enum(["team", "public", "link"]), kind: z.enum(["domain", "edge"]) }).meta({ id: "AppUrl" });
export type AppUrl = z.infer<typeof AppUrl>;

/** A running (or stopped, or failed) app of one project or of the workspace itself, on a runner with hosting. */
export const AppInstance = z
	.object({
		id: z.string(),
		state: HostedInstanceState,
		urls: z.array(AppUrl),
		sourceSha: z.string().nullable(),
		runnerId: z.string(),
		startedBy: z.string().nullable(),
		error: z.string().nullable(),
		updatedAt: z.string(),
	})
	.meta({ id: "AppInstance" });
export type AppInstance = z.infer<typeof AppInstance>;

/** An app as a project sees it: its config after the layers are merged, and its instance. */
export const ResolvedApp = z
	.object({
		repo: z.string(),
		repoId: z.string(),
		name: AppName,
		source: AppConfigLayer,
		spec: AppSpec,
		/** The same app also exists in a higher layer, which this one replaces. */
		overrides: AppConfigLayer.nullable(),
		/** Paths the app needs that this project's branch does not have; non-empty means "Not on this branch". */
		missing: z.array(z.string()),
		/** The project has no writable checkout of the repository. */
		noWorktree: z.boolean(),
		/** How many of its env variables need a value or link to an app that is not there (`…/env` lists them). */
		envIssues: z.number().int().min(0),
		instance: AppInstance.nullable(),
		/** The app keeps an address that spells a domain (browsers flag it): the one it has and the one a rename gives. */
		hostRename: z.object({ from: z.string(), to: z.string() }).nullish(),
		/** A `link` address of this app is listed in public certificate logs (its domain's TLS is `http01`): why, or null. */
		linkWarning: z.string().nullish(),
		/** `spec.deviceLinks` filled in, while the app and every app they name run; empty otherwise. */
		deviceLinks: z.array(z.object({ label: z.string(), url: z.string() })).optional(),
		/** The app has device links that cannot be filled in yet (it, or an app they name, is not running). */
		deviceLinksPending: z.boolean().optional(),
	})
	.meta({ id: "ResolvedApp" });
export type ResolvedApp = z.infer<typeof ResolvedApp>;

/** A runner with hosting, as the Apps tab and the workspace's apps settings list it. */
export const HostingRunnerChoice = z
	.object({
		id: z.string(),
		name: z.string(),
		/** `official`: one of Yard's runners with hosting (official hosting), shared by every organization its tier allows. */
		kind: z.enum(["org", "personal", "official"]),
		online: z.boolean(),
		/** The verified domain apps get URLs under; null: none (yet). */
		domain: z.string().nullable(),
		/** Apps also get a free name on the public edge (`<app>-<id>.<edgeDomain>`). */
		edgeDomain: z.string().nullable(),
	})
	.meta({ id: "HostingRunnerChoice" });
export type HostingRunnerChoice = z.infer<typeof HostingRunnerChoice>;

export const ProjectApps = z
	.object({
		apps: z.array(ResolvedApp),
		/** Apps hidden by a lower layer, so a person can bring them back. */
		hidden: z.array(z.object({ repo: z.string(), name: z.string(), by: AppConfigLayer })),
		/** The runner the apps run on. */
		runsOn: HostingRunnerChoice.nullable(),
		/** Why apps cannot start right now (no runner with hosting, offline, no storage bucket), or null. */
		blocked: z.string().nullable(),
	})
	.meta({ id: "ProjectApps" });
export type ProjectApps = z.infer<typeof ProjectApps>;

export const AppActionBody = z.object({ keepData: z.boolean().optional(), /** Start or restart under the address the naming rules make (an app that kept a domain-shaped one). */ renameHost: z.boolean().optional() }).meta({ id: "AppActionBody" });

export const AppLogs = z.object({ lines: z.array(AppLogLine) }).meta({ id: "AppLogs" });
export type AppLogs = z.infer<typeof AppLogs>;

export const DbQueryBody = z.object({ sql: z.string().min(1).max(20_000) }).meta({ id: "DbQueryBody" });

/** An env value as the API answers it: a secret's value never leaves the API. */
export const AppEnvEntry = z
	.object({
		/** Empty: every repository / every app. */
		repo: z.string().nullable(),
		app: z.string().nullable(),
		name: z.string(),
		value: z.string().nullable(),
		secret: z.boolean(),
		/** For a secret: whether a value is stored. */
		set: z.boolean(),
	})
	.meta({ id: "AppEnvEntry" });
export type AppEnvEntry = z.infer<typeof AppEnvEntry>;

export const AppEnvList = z.object({ entries: z.array(AppEnvEntry) }).meta({ id: "AppEnvList" });

/**
 * One variable an app gets, with where its value comes from. A secret's value is never here (`value: null`).
 * `raw` is the value as written when placeholders in it were filled in (`{{app.api.url}}/api/v1`).
 */
export const AppEnvVar = z
	.object({
		name: z.string(),
		value: z.string().nullable(),
		raw: z.string().nullable(),
		secret: z.boolean(),
		source: z.object({
			/** `injected` by hosting, a bound `database`, the app's own default (`spec`; `link` when it points at a sibling app), or a `row` of a layer's env. */
			kind: z.enum(["injected", "database", "link", "spec", "row"]),
			/** `database` and `link`: the app it points at. */
			app: z.string().nullable(),
			/** `row`: the layer it is in, and whether it is for every app, a repository or this app. */
			layer: z.enum(["workspace", "project", "environment"]).nullable(),
			scope: z.enum(["all", "repo", "app"]).nullable(),
		}),
		status: z.enum(["ok", "needs-value", "broken-link"]),
		/** Why it is not `ok`. */
		detail: z.string().nullable(),
	})
	.meta({ id: "AppEnvVar" });
export type AppEnvVar = z.infer<typeof AppEnvVar>;

/** Everything one app runs with, and how many of them are not `ok`. */
export const AppResolvedEnv = z.object({ repo: z.string(), app: z.string(), vars: z.array(AppEnvVar), issues: z.number().int().min(0) }).meta({ id: "AppResolvedEnv" });
export type AppResolvedEnv = z.infer<typeof AppResolvedEnv>;

/**
 * Sets one variable for one app in a layer (a row of that app's own, which wins over what it inherits). A secret
 * sent with `value: null` keeps the stored value.
 */
/** One variable of one app. A secret's new value comes `sealed` to the org vault (decision 22), with `value: null`. */
export const PutAppEnvVarBody = z.object({ value: z.string().max(8000).nullable(), secret: z.boolean().default(false), sealed: SealedSecret.optional() }).meta({ id: "PutAppEnvVarBody" });
export type PutAppEnvVarBody = z.infer<typeof PutAppEnvVarBody>;

/**
 * Replaces a layer's env. A secret sent with `value: null` keeps its stored
 * value, so a form can send back what it was shown. A secret's new value comes
 * `sealed` to the org vault (decision 22), with `value: null`.
 */
export const PutAppEnvBody = z
	.object({
		entries: z
			.array(
				z.object({
					repo: z.string().nullable().default(null),
					app: AppName.nullable().default(null),
					name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "letters, digits and _"),
					value: z.string().max(8000).nullable(),
					secret: z.boolean().default(false),
					sealed: SealedSecret.optional(),
				}),
			)
			.max(500),
	})
	.meta({ id: "PutAppEnvBody" });
export type PutAppEnvBody = z.infer<typeof PutAppEnvBody>;

/** The apps a workspace (or an org, per repository) defines, for the settings pages. */
export const AppConfigList = z.object({ configs: z.array(AppConfig) }).meta({ id: "AppConfigList" });

/**
 * A domain a workspace's apps can get their addresses under: one of the hosting runner's verified domains, or the
 * public edge's. `proxiedBy` names the runner that passes every request on when the domain belongs to another runner
 * than the one hosting (the edge); null: the hosting runner answers at the domain itself.
 */
export const WorkspaceAppsDomain = z
	.object({
		domain: z.string(),
		/** The runner the domain is set up on. */
		runnerId: z.string(),
		runnerName: z.string(),
		/** How requests get to the hosting runner: at its own address, or through a tunnel it opens to the edge. */
		reach: z.enum(["direct", "tunnel"]),
		proxiedBy: z.string().nullable(),
	})
	.meta({ id: "WorkspaceAppsDomain" });
export type WorkspaceAppsDomain = z.infer<typeof WorkspaceAppsDomain>;

export const AppVisibility = z.enum(["team", "public"]).meta({ id: "AppVisibility" });
export type AppVisibility = z.infer<typeof AppVisibility>;

/**
 * Where a workspace's apps run and what their addresses are under. `runnerId` null: the workspace's own runner if it
 * hosts, else one of the org's. `domain`: the one in use (the stored choice while it is still on offer, else the
 * runner's default); null while the hosting runner has none.
 */
export const WorkspaceAppsSettings = z
	.object({
		runnerId: z.string().nullable(),
		runners: z.array(HostingRunnerChoice),
		/** The runner the apps run on right now, after `runnerId` is resolved; null: none hosts. */
		hostedOn: z.object({ id: z.string(), name: z.string() }).nullable(),
		domain: z.string().nullable(),
		domains: z.array(WorkspaceAppsDomain),
		/** Who can open a project preview started from now on, where its app's config does not say. */
		previewVisibility: AppVisibility,
	})
	.meta({ id: "WorkspaceAppsSettings" });
export type WorkspaceAppsSettings = z.infer<typeof WorkspaceAppsSettings>;
/** Only the fields sent change. `domain` null: back to the runner's default. */
export const PutWorkspaceAppsSettingsBody = z
	.object({ runnerId: z.string().nullable().optional(), domain: z.string().trim().toLowerCase().max(253).nullable().optional(), previewVisibility: AppVisibility.optional() })
	.meta({ id: "PutWorkspaceAppsSettingsBody" });

/** A running app of an open project, as the workspace's Apps page lists it. */
export const ProjectPreview = z
	.object({
		containerId: z.string(),
		slug: z.string(),
		title: z.string(),
		repo: z.string(),
		name: AppName,
		instance: AppInstance,
	})
	.meta({ id: "ProjectPreview" });
export type ProjectPreview = z.infer<typeof ProjectPreview>;

/** The workspace's own apps (run from its copy of each repository, on the base branch), and the previews of its open projects. */
export const WorkspaceApps = ProjectApps.extend({ previews: z.array(ProjectPreview) }).meta({ id: "WorkspaceApps" });
export type WorkspaceApps = z.infer<typeof WorkspaceApps>;

export const WorkspaceAppsRunning = z.object({ running: z.number().int() }).meta({ id: "WorkspaceAppsRunning" });

/** At most this many environments per workspace (docs/hosting.md, Environments). */
export const APP_ENVIRONMENTS_MAX = 10;
/** An environment's slug: it goes in its apps' addresses, `<app>-<slug>-<workspace>.<domain>`. */
export const APP_ENVIRONMENT_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])?$/;

/** A branch name git accepts (`git check-ref-format --branch`), never one that starts with `-`. */
export const GitBranchName = z.string().refine(isGitBranchName, "Not a branch name.").meta({ id: "GitBranchName" });

/** Which branch an environment runs of one repository of the workspace. */
export const AppEnvironmentSource = z
	.object({
		repo: z.string(),
		/** Null: the repository's base branch, which `baseBranch` names. */
		branch: z.string().nullable(),
		baseBranch: z.string().nullable(),
		/** The branch is not on the remote any more: its apps keep running on the last source they got. */
		gone: z.boolean(),
	})
	.meta({ id: "AppEnvironmentSource" });
export type AppEnvironmentSource = z.infer<typeof AppEnvironmentSource>;

/** A named set of instances of the workspace's apps with no project behind it, from a branch chosen per repository. */
export const AppEnvironment = z
	.object({
		id: z.string(),
		name: z.string(),
		slug: z.string(),
		/** One per repository of the workspace. */
		sources: z.array(AppEnvironmentSource),
		/** How many of its apps run, and how many it has been started with. */
		running: z.number().int(),
		total: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "AppEnvironment" });
export type AppEnvironment = z.infer<typeof AppEnvironment>;

export const AppEnvironmentList = z.object({ environments: z.array(AppEnvironment), max: z.number().int() }).meta({ id: "AppEnvironmentList" });
export type AppEnvironmentList = z.infer<typeof AppEnvironmentList>;

const AppEnvironmentSourceInput = z.object({ repo: z.string().min(1).max(200), branch: GitBranchName.nullable() });

/** A new environment. The slug comes from the name when it is left out; `start` starts its apps at once. */
export const CreateAppEnvironmentBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		slug: z.string().regex(APP_ENVIRONMENT_SLUG, "1 to 20 lowercase letters, numbers and dashes, with a letter or number at each end.").optional(),
		sources: z.array(AppEnvironmentSourceInput).max(50).optional(),
		start: z.boolean().optional(),
	})
	.meta({ id: "CreateAppEnvironmentBody" });
export type CreateAppEnvironmentBody = z.infer<typeof CreateAppEnvironmentBody>;

/** Only the fields sent change; a repository left out of `sources` keeps its branch. A changed branch restarts that repository's running apps. */
export const PatchAppEnvironmentBody = z
	.object({ name: z.string().trim().min(1).max(60).optional(), sources: z.array(AppEnvironmentSourceInput).max(50).optional() })
	.meta({ id: "PatchAppEnvironmentBody" });
export type PatchAppEnvironmentBody = z.infer<typeof PatchAppEnvironmentBody>;

/** An environment's apps with their instances, as the workspace's own are listed (no previews). */
export const AppEnvironmentApps = ProjectApps.extend({ environment: AppEnvironment }).meta({ id: "AppEnvironmentApps" });
export type AppEnvironmentApps = z.infer<typeof AppEnvironmentApps>;

export const HostedTicketBody = z.object({ url: z.string().url().max(2000) }).meta({ id: "HostedTicketBody" });
export const HostedTicket = z
	.object({
		/** Open this to sign in to the app's host: it sets a cookie on that host only and goes on to `url`. */
		redirect: z.string(),
		/** The same ticket, for a header (`x-yard-ticket`) from a script. */
		ticket: z.string(),
		expiresAt: z.string(),
	})
	.meta({ id: "HostedTicket" });

/**
 * Saves an app the agent proposed in a chat, as the person edited it on its card, to the layer they chose.
 * `projectId`: the project, for the project layer. The repository is the one the proposal names.
 *
 * `secrets`: the proposal's secrets as the person left them on the card (one switched to "I'll paste my own" comes
 * without `generate`). Left out: the proposal's own. Each becomes an env value of that app in the same layer, unless
 * a value of that name already applies to the app; a generated value never leaves the API.
 */
export const ConfirmAppProposalBody = z
	.object({ layer: z.enum(["workspace", "project"]), projectId: z.string().max(64).optional(), name: AppName, spec: AppSpec, secrets: z.array(AppSecretProposal).max(40).optional() })
	.meta({ id: "ConfirmAppProposalBody" });
export type ConfirmAppProposalBody = z.infer<typeof ConfirmAppProposalBody>;
