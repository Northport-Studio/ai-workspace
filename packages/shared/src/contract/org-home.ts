import { z } from "zod";
import { ProjectColour } from "./project.ts";

/**
 * The org home in one call (plan O, O2): `GET /v1/orgs/{org}/home`. Only over the projects the caller can open; a
 * guest (someone who sees only the projects granted to them) gets no org-wide tiles, agents or machines.
 */

/** A machine as the home shows it: its name and whether it is connected. */
export const OrgHomeMachine = z
	.object({
		id: z.string(),
		name: z.string(),
		kind: z.enum(["computer", "box", "phone"]),
		online: z.boolean(),
		lastSeenAt: z.string().nullable(),
		/** CPU in use, 0 to 100, from its last reading; absent while it is offline or has not reported. */
		cpuPercent: z.number().nullable().optional(),
		/** Whether the caller may wake or set it up: an org admin for an org machine, its owner for a personal one. */
		canManage: z.boolean().optional(),
	})
	.meta({ id: "OrgHomeMachine" });
export type OrgHomeMachine = z.infer<typeof OrgHomeMachine>;

/** One project card: its dot, name and key, where it runs, and what is in it. */
export const OrgHomeProject = z
	.object({
		id: z.string(),
		slug: z.string(),
		key: z.string().nullable(),
		name: z.string(),
		colour: ProjectColour,
		/** Card order (`PATCH /v1/orgs/{org}/projects/order`); ties go by when it was made. */
		position: z.number().int(),
		status: z.enum(["provisioning", "ready", "error"]),
		/** Its default machine (`.p-runloc`); null when it has none. */
		machine: z.object({ id: z.string(), name: z.string(), online: z.boolean() }).nullable(),
		counts: z.object({
			openItems: z.number().int(),
			needsYou: z.number().int(),
			docs: z.number().int(),
			runsToday: z.number().int(),
			running: z.number().int(),
			prototypes: z.number().int().optional(),
			automations: z.number().int().optional(),
			apps: z.number().int().optional(),
			repos: z.number().int().optional(),
		}),
		/** The cycle running today, for the card's foot ("Cycle 8 · ends 9 Jan"). */
		cycle: z.object({ name: z.string(), endsOn: z.string() }).nullable().optional(),
		/** Tests failing in its latest test run. */
		failingTests: z.number().int().optional(),
		/** Its apps that are live now. */
		liveApps: z.number().int().optional(),
		updatedAt: z.string(),
	})
	.meta({ id: "OrgHomeProject" });
export type OrgHomeProject = z.infer<typeof OrgHomeProject>;

/** The "Shared across the org" tiles (`.p-stat`). */
export const OrgHomeShared = z
	.object({
		inbox: z.number().int(),
		people: z.number().int(),
		agents: z.number().int(),
		integrations: z.number().int(),
		machines: z.object({ online: z.number().int(), total: z.number().int() }),
		/** Chat channels the caller's org has: org-wide ones and project ones. */
		chat: z.object({ org: z.number().int(), project: z.number().int() }).optional(),
		/** Saved logins, and how many have expired or need signing in again. */
		logins: z.object({ total: z.number().int(), expired: z.number().int() }).optional(),
		secrets: z.number().int().optional(),
		/** Org members who are guests (clients). */
		guests: z.number().int().optional(),
	})
	.meta({ id: "OrgHomeShared" });
export type OrgHomeShared = z.infer<typeof OrgHomeShared>;

export const OrgHomeAgent = z
	.object({
		id: z.string(),
		name: z.string(),
		provider: z.string(),
		model: z.string(),
		/** The item it is working on now (assigned and running), with where it runs; null when idle. */
		task: z.object({ ref: z.string(), title: z.string(), projectKey: z.string(), machine: z.string().nullable() }).nullable().optional(),
	})
	.meta({ id: "OrgHomeAgent" });
export type OrgHomeAgent = z.infer<typeof OrgHomeAgent>;

/** An automation's next run. */
export const OrgHomeNextRun = z
	.object({
		automationId: z.string(),
		slug: z.string(),
		title: z.string(),
		projectKey: z.string().nullable(),
		at: z.string(),
		/** Its first trigger's type. */
		trigger: z.enum(["manual", "schedule", "webhook", "ping", "event", "tag", "files"]).nullable().optional(),
		/** How its last runs went. */
		health: z.enum(["up", "degraded", "down", "unknown"]).nullable().optional(),
		/** The machine it runs on, by name. */
		machine: z.string().nullable().optional(),
	})
	.meta({ id: "OrgHomeNextRun" });
export type OrgHomeNextRun = z.infer<typeof OrgHomeNextRun>;

/** Something that changed lately: an item, by its `KEY-n`. */
export const OrgHomeActivity = z
	.object({
		kind: z.literal("item"),
		/** The item's id, for dragging its chip. */
		id: z.string().optional(),
		ref: z.string(),
		title: z.string(),
		projectKey: z.string(),
		status: z.string(),
		at: z.string(),
		/** Who last moved it: the person who set its status, else its agent, else who made it. */
		actor: z.object({ name: z.string(), agent: z.boolean() }).nullable().optional(),
	})
	.meta({ id: "OrgHomeActivity" });
export type OrgHomeActivity = z.infer<typeof OrgHomeActivity>;

export const OrgHome = z
	.object({
		org: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
		/** The caller sees only granted projects and no org-wide tiles. */
		guest: z.boolean(),
		projects: z.array(OrgHomeProject),
		/** Null for a guest. */
		shared: OrgHomeShared.nullable(),
		agents: z.array(OrgHomeAgent),
		nextRuns: z.array(OrgHomeNextRun),
		machines: z.array(OrgHomeMachine),
		activity: z.array(OrgHomeActivity),
		/** Items over every project the caller can open that wait for a person. */
		needsYou: z.number().int(),
		/** The GitHub account the org's app is installed on, and its connected repos; null when there is none. */
		github: z.object({ login: z.string(), repos: z.number().int() }).nullable().optional(),
		/** The org's people, for the head's avatars (at most 8). */
		members: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
		/** The org's project templates, for New › From template. */
		templates: z.array(z.object({ slug: z.string(), name: z.string() })).optional(),
		/** Enabled automations over the caller's projects ("All 9"). */
		automations: z.number().int().optional(),
		/** Where new work runs by default (`org.runDefault`). */
		runDefault: z.enum(["own_machine", "remote_box"]).optional(),
	})
	.meta({ id: "OrgHome" });
export type OrgHome = z.infer<typeof OrgHome>;

/** The project cards in their new order: every id the caller moved, first to last. Ids not listed keep their place after them. */
export const ProjectOrderBody = z.object({ order: z.array(z.string().max(40)).min(1).max(500) }).meta({ id: "ProjectOrderBody" });
export type ProjectOrderBody = z.infer<typeof ProjectOrderBody>;

export const ProjectOrder = z.object({ order: z.array(z.string()) }).meta({ id: "ProjectOrder" });
export type ProjectOrder = z.infer<typeof ProjectOrder>;
