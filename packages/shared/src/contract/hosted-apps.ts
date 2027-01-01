/**
 * Hosted apps (plan A68, A69): demos and previews served by the organization's own runners, each a `.app` bundle
 * (`objects/app.ts`) indexed by the `app` table. What the Apps list shows (apps, the runners that host them, 14 days
 * of uptime) and what the Deploy panel sends and gets back.
 */
import { z } from "zod";
import { AppAccess, AppPersistence, AppSubdomain } from "../objects/app.ts";

export const HostedAppStatus = z.enum(["live", "deploying", "crashing", "waiting", "stopped"]).meta({ id: "HostedAppStatus" });
export type HostedAppStatus = z.infer<typeof HostedAppStatus>;

/** One day of uptime: the share of checks that answered, null for a day without checks. */
export const UptimeDay = z.object({ day: z.string(), percent: z.number().nullable() }).meta({ id: "UptimeDay" });
export type UptimeDay = z.infer<typeof UptimeDay>;

export const UptimeSeries = z
	.object({
		days: z.array(UptimeDay),
		/** Over the whole span; null without any check. */
		percent: z.number().nullable(),
	})
	.meta({ id: "UptimeSeries" });
export type UptimeSeries = z.infer<typeof UptimeSeries>;

export const HostedAppRunner = z.object({ id: z.string(), name: z.string(), online: z.boolean() }).meta({ id: "HostedAppRunner" });

export const HostedApp = z
	.object({
		id: z.string(),
		projectId: z.string(),
		/** The project's key (`SHED`), null when it has none. */
		projectKey: z.string().nullable(),
		projectName: z.string(),
		name: z.string(),
		title: z.string(),
		subdomain: z.string(),
		/** `https://<subdomain>.<hosting domain>`; null while the organization has no hosting domain. */
		url: z.string().nullable(),
		access: AppAccess,
		persistence: AppPersistence,
		stopAfterDays: z.number().int().nullable(),
		runsOn: HostedAppRunner.nullable(),
		status: HostedAppStatus,
		/** Why it is crashing (the runner's last error); null otherwise. */
		error: z.string().nullable().default(null),
		uptime: UptimeSeries,
		updatedAt: z.string(),
	})
	.meta({ id: "HostedApp" });
export type HostedApp = z.infer<typeof HostedApp>;

/** A runner as the Apps page's tiles show it. */
export const RunnerTile = z
	.object({
		id: z.string(),
		name: z.string(),
		/** One person's machine (local) or a shared one (remote). */
		where: z.enum(["local", "remote"]),
		online: z.boolean(),
		hosting: z.boolean(),
		apps: z.number().int(),
		cpuPercent: z.number().nullable(),
		diskPercent: z.number().nullable(),
		lastSeenAt: z.string().nullable(),
	})
	.meta({ id: "RunnerTile" });
export type RunnerTile = z.infer<typeof RunnerTile>;

export const HostedAppList = z
	.object({
		apps: z.array(HostedApp),
		runners: z.array(RunnerTile),
		/** The organization's hosting domain (`northport.run`), null when no runner has hosting on with one. */
		domain: z.string().nullable(),
	})
	.meta({ id: "HostedAppList" });
export type HostedAppList = z.infer<typeof HostedAppList>;

/** What the Deploy panel sends: a new demo (`POST /projects/{p}/apps`) or a new deploy of one (`POST /apps/{id}/deploy`). */
export const DeployRequest = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		/** What is built: a repository of the project and its branch. */
		repo: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/).optional(),
		ref: z.string().max(200).nullable().optional(),
		runsOn: z.string().min(1).max(64),
		subdomain: AppSubdomain,
		access: AppAccess.default("link"),
		/** For `password` access; hashed, never stored as written. */
		password: z.string().min(8).max(200).optional(),
		persistence: AppPersistence.default("keep"),
		stopAfterDays: z.number().int().min(1).max(365).nullable().optional(),
	})
	.refine((b) => b.access !== "password" || !!b.password, { path: ["password"], message: "a password is needed for password access" })
	.meta({ id: "DeployRequest" });
export type DeployRequest = z.infer<typeof DeployRequest>;

export const DeployStepId = z.enum(["pull", "volume", "start", "address", "post"]).meta({ id: "DeployStepId" });
export type DeployStepId = z.infer<typeof DeployStepId>;
export const DeployStepState = z.enum(["pending", "running", "done", "failed", "waiting"]).meta({ id: "DeployStepState" });
export type DeployStepState = z.infer<typeof DeployStepState>;

export const DeployStep = z
	.object({ id: DeployStepId, label: z.string(), state: DeployStepState, ms: z.number().int().nullable(), note: z.string().nullable() })
	.meta({ id: "DeployStep" });
export type DeployStep = z.infer<typeof DeployStep>;

export const DeployResult = z.object({ app: HostedApp, steps: z.array(DeployStep) }).meta({ id: "DeployResult" });
export type DeployResult = z.infer<typeof DeployResult>;

export const SubdomainAvailability = z
	.object({
		subdomain: z.string(),
		available: z.boolean(),
		/** Why not: `taken`, `reserved` or `invalid`. */
		reason: z.enum(["taken", "reserved", "invalid"]).nullable(),
		/** The address it would have, when the organization has a hosting domain. */
		address: z.string().nullable(),
	})
	.meta({ id: "SubdomainAvailability" });
export type SubdomainAvailability = z.infer<typeof SubdomainAvailability>;

export const SubdomainQuery = z.object({ org: z.string().min(1).max(100), app: z.string().max(64).optional() }).meta({ id: "SubdomainQuery" });

/** One start of an app (A72, the Deploys log). */
export const AppDeployEntry = z
	.object({
		id: z.string(),
		kind: z.enum(["deploy", "restart", "wake", "move", "reset"]),
		status: z.enum(["running", "live", "failed"]),
		runnerName: z.string().nullable(),
		sourceSha: z.string().nullable(),
		error: z.string().nullable(),
		startedBy: z.string().nullable(),
		startedAt: z.string(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "AppDeployEntry" });
export type AppDeployEntry = z.infer<typeof AppDeployEntry>;

/** A line of an app's log: from the app (`run`, `build`, `system`) or the proxy (`proxy`). `seq` orders and pages them. */
export const AppLogEntry = z.object({ seq: z.number().int(), t: z.number(), stream: z.enum(["build", "run", "system", "proxy"]), text: z.string() }).meta({ id: "AppLogEntry" });
export type AppLogEntry = z.infer<typeof AppLogEntry>;

export const AppLogsQuery = z.object({
	/** `app`: build, run and system lines; `proxy`: the requests; both from the runner. */
	stream: z.enum(["app", "proxy"]).default("app"),
	/** Only lines after this `seq` (Follow). */
	since: z.coerce.number().int().min(0).default(0),
	tail: z.coerce.number().int().min(1).max(2000).default(500),
});

/** `online` false: the runner is away and there are no lines to show now. */
export const HostedAppLogs = z.object({ lines: z.array(AppLogEntry), online: z.boolean() }).meta({ id: "HostedAppLogs" });
export type HostedAppLogs = z.infer<typeof HostedAppLogs>;

export const AppDeployList = z.object({ deploys: z.array(AppDeployEntry) }).meta({ id: "AppDeployList" });
export type AppDeployList = z.infer<typeof AppDeployList>;

/** A port of the app as its page's Ports tab shows it (`AppSpec.ports`, defaults filled in). */
export const AppConfigPort = z
	.object({
		name: z.string(),
		port: z.number().int(),
		protocol: z.enum(["http", "ws", "tcp"]),
		public: z.boolean(),
		/** Who may open it; null: the app's own access. */
		visibility: z.enum(["team", "public", "link"]).nullable(),
		forward: z.array(z.object({ path: z.string(), app: z.string() })),
	})
	.meta({ id: "AppConfigPort" });
export type AppConfigPort = z.infer<typeof AppConfigPort>;

/**
 * An app's `app.yaml` (A71), read on its runner and parsed here, for the app page's Config, Ports and Data tabs: the
 * text to edit (saved through `PUT /objects/{id}/file`, `mtimeMs` its base) and what it says. `online` false: the
 * project's runner is away, nothing could be read. `error`: why the file does not read as `yard/app@1`.
 */
export const HostedAppConfig = z
	.object({
		online: z.boolean(),
		yaml: z.string().nullable(),
		mtimeMs: z.number().nullable(),
		error: z.string().nullable(),
		kind: z.string().nullable(),
		source: z.object({ repo: z.string(), ref: z.string().nullable() }).nullable(),
		ports: z.array(AppConfigPort),
		volumes: z.array(z.object({ name: z.string(), path: z.string() })),
		/** `reset_daily`: the bundle folder the data starts from each day. */
		seed: z.string().nullable(),
	})
	.meta({ id: "HostedAppConfig" });
export type HostedAppConfig = z.infer<typeof HostedAppConfig>;

/** Moving an app to another runner: with its saves (`keep` persistence), copied through the storage bucket. */
export const MoveAppRequest = z.object({ runnerId: z.string().min(1) }).meta({ id: "MoveAppRequest" });
export type MoveAppRequest = z.infer<typeof MoveAppRequest>;

/** Moving an app's bundle to another project of the same organization; it keeps its address and its runner. */
export const MoveAppProjectRequest = z.object({ projectId: z.string().min(1).max(64) }).meta({ id: "MoveAppProjectRequest" });
export type MoveAppProjectRequest = z.infer<typeof MoveAppProjectRequest>;

/** What `/open-app` needs to know about an app address before it asks anything (no secrets; public). */
export const AppGate = z
	.object({ title: z.string(), access: AppAccess, host: z.string() })
	.meta({ id: "AppGate" });
export type AppGate = z.infer<typeof AppGate>;

export const AppUnlockRequest = z.object({ url: z.string().max(2000), password: z.string().min(1).max(200) }).meta({ id: "AppUnlockRequest" });
export type AppUnlockRequest = z.infer<typeof AppUnlockRequest>;
export const AppUnlockResult = z.object({ redirect: z.string() }).meta({ id: "AppUnlockResult" });
export type AppUnlockResult = z.infer<typeof AppUnlockResult>;

/** Names that are never an app's address. */
export const RESERVED_SUBDOMAINS = new Set(["www", "api", "app", "admin", "mail", "status", "docs", "edge", "yard", "runner", "runners", "login", "auth"]);
