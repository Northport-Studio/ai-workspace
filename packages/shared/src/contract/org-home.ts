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
		}),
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
	})
	.meta({ id: "OrgHomeShared" });
export type OrgHomeShared = z.infer<typeof OrgHomeShared>;

export const OrgHomeAgent = z.object({ id: z.string(), name: z.string(), provider: z.string(), model: z.string() }).meta({ id: "OrgHomeAgent" });
export type OrgHomeAgent = z.infer<typeof OrgHomeAgent>;

/** An automation's next run. */
export const OrgHomeNextRun = z
	.object({ automationId: z.string(), slug: z.string(), title: z.string(), projectKey: z.string().nullable(), at: z.string() })
	.meta({ id: "OrgHomeNextRun" });
export type OrgHomeNextRun = z.infer<typeof OrgHomeNextRun>;

/** Something that changed lately: an item, by its `KEY-n`. */
export const OrgHomeActivity = z
	.object({ kind: z.literal("item"), ref: z.string(), title: z.string(), projectKey: z.string(), status: z.string(), at: z.string() })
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
	})
	.meta({ id: "OrgHome" });
export type OrgHome = z.infer<typeof OrgHome>;

/** The project cards in their new order: every id the caller moved, first to last. Ids not listed keep their place after them. */
export const ProjectOrderBody = z.object({ order: z.array(z.string().max(40)).min(1).max(500) }).meta({ id: "ProjectOrderBody" });
export type ProjectOrderBody = z.infer<typeof ProjectOrderBody>;

export const ProjectOrder = z.object({ order: z.array(z.string()) }).meta({ id: "ProjectOrder" });
export type ProjectOrder = z.infer<typeof ProjectOrder>;
