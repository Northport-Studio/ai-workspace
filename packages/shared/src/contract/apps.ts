/**
 * Apps in projects (docs/hoster.md): the config layers, what a project's Apps
 * tab shows, env values and the data browser.
 */
import { z } from "zod";
import { AppLogLine, AppName, AppSpec, DbRows, DbTable, HosterInstanceState } from "../protocol/hoster.ts";

export { AppName, AppSpec, DbRows, DbTable };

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

export const AppUrl = z.object({ port: z.string(), url: z.string(), visibility: z.enum(["team", "public"]) }).meta({ id: "AppUrl" });
export type AppUrl = z.infer<typeof AppUrl>;

/** A running (or stopped, or failed) app of one project, on a hoster. */
export const AppInstance = z
	.object({
		id: z.string(),
		state: HosterInstanceState,
		urls: z.array(AppUrl),
		sourceSha: z.string().nullable(),
		hosterId: z.string(),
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
		instance: AppInstance.nullable(),
	})
	.meta({ id: "ResolvedApp" });
export type ResolvedApp = z.infer<typeof ResolvedApp>;

export const ProjectApps = z
	.object({
		apps: z.array(ResolvedApp),
		/** Apps hidden by a lower layer, so a person can bring them back. */
		hidden: z.array(z.object({ repo: z.string(), name: z.string(), by: AppConfigLayer })),
		hoster: z.object({ id: z.string(), name: z.string(), domain: z.string().nullable(), online: z.boolean(), kind: z.enum(["official", "org"]) }).nullable(),
		/** Why apps cannot start right now (no hoster online, no storage bucket), or null. */
		blocked: z.string().nullable(),
	})
	.meta({ id: "ProjectApps" });
export type ProjectApps = z.infer<typeof ProjectApps>;

export const AppActionBody = z.object({ keepData: z.boolean().optional() }).meta({ id: "AppActionBody" });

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
 * Replaces a layer's env. A secret sent with `value: null` keeps its stored
 * value, so a form can send back what it was shown.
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
				}),
			)
			.max(500),
	})
	.meta({ id: "PutAppEnvBody" });
export type PutAppEnvBody = z.infer<typeof PutAppEnvBody>;

/** The apps a workspace (or an org, per repository) defines, for the settings pages. */
export const AppConfigList = z.object({ configs: z.array(AppConfig) }).meta({ id: "AppConfigList" });

/** Which hoster a workspace's apps run on; null: the org's, else an official one. */
export const WorkspaceAppsSettings = z
	.object({
		hosterId: z.string().nullable(),
		hosters: z.array(z.object({ id: z.string(), name: z.string(), domain: z.string().nullable(), online: z.boolean(), kind: z.enum(["official", "org"]) })),
	})
	.meta({ id: "WorkspaceAppsSettings" });
export const PutWorkspaceAppsSettingsBody = z.object({ hosterId: z.string().nullable() }).meta({ id: "PutWorkspaceAppsSettingsBody" });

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
 */
export const ConfirmAppProposalBody = z
	.object({ layer: z.enum(["workspace", "project"]), projectId: z.string().max(64).optional(), name: AppName, spec: AppSpec })
	.meta({ id: "ConfirmAppProposalBody" });
export type ConfirmAppProposalBody = z.infer<typeof ConfirmAppProposalBody>;
