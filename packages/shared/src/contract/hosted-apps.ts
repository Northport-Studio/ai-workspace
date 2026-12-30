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

/** Names that are never an app's address. */
export const RESERVED_SUBDOMAINS = new Set(["www", "api", "app", "admin", "mail", "status", "docs", "edge", "yard", "runner", "runners", "login", "auth"]);
