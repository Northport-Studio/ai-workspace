import { z } from "zod";
import { UptimeDay } from "./hosted-apps.ts";
import { ProjectColour } from "./project.ts";

/**
 * The project home in one call (plan O, O6): `GET /v1/projects/{project}/home`. Every card of `/[org]/[key]` reads
 * from it: prototypes, items with the current cycle, docs, worktrees, automations and apps (the org's own automations
 * come along, flagged `fromOrg`), recent activity, and where "Run locally" and "Run on box" would run (O53).
 */

export const ProjectHomeMachine = z
	.object({ id: z.string(), name: z.string(), kind: z.enum(["computer", "box", "phone"]), online: z.boolean(), hosting: z.boolean() })
	.meta({ id: "ProjectHomeMachine" });
export type ProjectHomeMachine = z.infer<typeof ProjectHomeMachine>;

export const ProjectHomeMember = z.object({ id: z.string(), name: z.string(), role: z.enum(["owner", "editor", "viewer"]) }).meta({ id: "ProjectHomeMember" });
export type ProjectHomeMember = z.infer<typeof ProjectHomeMember>;

/** Who did something: a person or an agent, by name. */
export const ProjectHomeActor = z.object({ kind: z.enum(["user", "agent"]), name: z.string() }).meta({ id: "ProjectHomeActor" });
export type ProjectHomeActor = z.infer<typeof ProjectHomeActor>;

/** A prototype or doc, as the card lists it. */
export const ProjectHomeObject = z
	.object({
		id: z.string(),
		title: z.string(),
		path: z.string(),
		updatedAt: z.string(),
		/** Who last changed it (a doc) or made it (a prototype); null when nobody is known. */
		author: ProjectHomeActor.nullable(),
		/** The item it was made for (`KEY-n`, its `made_by` link); null when none. */
		madeFor: z.string().nullable(),
	})
	.meta({ id: "ProjectHomeObject" });
export type ProjectHomeObject = z.infer<typeof ProjectHomeObject>;

export const ProjectHomeItem = z
	.object({
		id: z.string(),
		/** `KEY-n`, or `#n` when the project has no key. */
		ref: z.string(),
		title: z.string(),
		status: z.enum(["needs_you", "agents_working", "queued", "planned", "done"]),
		assignee: z.object({ kind: z.enum(["user", "agent"]), id: z.string(), name: z.string() }).nullable(),
	})
	.meta({ id: "ProjectHomeItem" });
export type ProjectHomeItem = z.infer<typeof ProjectHomeItem>;

export const ProjectHomeCycle = z
	.object({ id: z.string(), name: z.string(), startsOn: z.string(), endsOn: z.string(), done: z.number().int(), total: z.number().int() })
	.meta({ id: "ProjectHomeCycle" });
export type ProjectHomeCycle = z.infer<typeof ProjectHomeCycle>;

/** A worktree of one of the project's items: its repository, branch and pull request (`#m-tree`). */
export const ProjectHomeWorktree = z
	.object({
		id: z.string(),
		repo: z.string(),
		/** The item's checkout folder (its container's slug): the Code app opens the worktree by it. */
		container: z.string(),
		branch: z.string(),
		base: z.string(),
		itemRef: z.string().nullable(),
		ahead: z.number().int(),
		dirty: z.number().int(),
		pr: z.object({ number: z.number().int(), url: z.string().nullable(), state: z.enum(["open", "closed", "merged"]).nullable() }).nullable(),
		/** The agent working the item, when one is assigned: its name and provider (for its mark). */
		agent: z.object({ name: z.string(), provider: z.string().nullable() }).nullable(),
	})
	.meta({ id: "ProjectHomeWorktree" });
export type ProjectHomeWorktree = z.infer<typeof ProjectHomeWorktree>;

export const ProjectHomeAutomation = z
	.object({
		id: z.string(),
		slug: z.string(),
		title: z.string(),
		enabled: z.boolean(),
		nextRunAt: z.string().nullable(),
		lastHealth: z.string().nullable(),
		/** An org-wide automation (no project of its own): shown with "from org", edited in org settings. */
		fromOrg: z.boolean(),
	})
	.meta({ id: "ProjectHomeAutomation" });
export type ProjectHomeAutomation = z.infer<typeof ProjectHomeAutomation>;

export const ProjectHomeApp = z
	.object({
		id: z.string(),
		title: z.string(),
		subdomain: z.string(),
		url: z.string().nullable(),
		status: z.enum(["live", "deploying", "crashing", "waiting", "stopped"]),
		runsOn: z.object({ id: z.string(), name: z.string(), online: z.boolean() }).nullable(),
		/** The last 14 days of uptime, oldest first (as the Apps list reads it). */
		uptime: z.array(UptimeDay),
	})
	.meta({ id: "ProjectHomeApp" });
export type ProjectHomeApp = z.infer<typeof ProjectHomeApp>;

export const ProjectHomeRun = z
	.object({ id: z.string(), number: z.number().int(), kind: z.string(), status: z.string(), location: z.string(), startedAt: z.string() })
	.meta({ id: "ProjectHomeRun" });
export type ProjectHomeRun = z.infer<typeof ProjectHomeRun>;

/**
 * One line of the Activity card. `link` is a mention of something here from another project's object (`from` names
 * that project, so the line shows its key); `id` and `ref` are then the thing mentioned here.
 */
export const ProjectHomeActivity = z
	.object({
		kind: z.enum(["item", "doc", "prototype", "app", "link"]),
		id: z.string(),
		ref: z.string().nullable(),
		title: z.string(),
		at: z.string(),
		/** Who did it, when known. */
		actor: ProjectHomeActor.nullable(),
		/** Another project the line comes from (a `link`); null for this project's own. */
		from: z.object({ key: z.string().nullable(), name: z.string(), colour: ProjectColour }).nullable(),
	})
	.meta({ id: "ProjectHomeActivity" });
export type ProjectHomeActivity = z.infer<typeof ProjectHomeActivity>;

/**
 * Where `#m-run` runs the project (O53): `local` is a computer of the org's the caller set up (this machine),
 * `box` an org box that hosts apps; `app` is the project's first hosted app, the thing that is run. Null: none.
 */
export const ProjectRunTargets = z
	.object({ local: ProjectHomeMachine.nullable(), box: ProjectHomeMachine.nullable(), app: ProjectHomeApp.nullable() })
	.meta({ id: "ProjectRunTargets" });
export type ProjectRunTargets = z.infer<typeof ProjectRunTargets>;

const counted = <T extends z.ZodType>(row: T) => z.object({ count: z.number().int(), rows: z.array(row) });

export const ProjectHome = z
	.object({
		project: z.object({
			id: z.string(),
			key: z.string().nullable(),
			slug: z.string(),
			name: z.string(),
			colour: ProjectColour,
			defaultAgent: z.string().nullable(),
			/** The caller may change things here (an editor or owner). */
			canEdit: z.boolean(),
			/** The lede: the description of the project's first repository that has one (from GitHub); null when none. */
			description: z.string().nullable(),
			/** The project's own object (kind `project`): what the right panel's Comments tab comments on. */
			objectId: z.string(),
			/** Open comment threads on it. */
			comments: z.number().int(),
		}),
		/** The project's channel (the oldest open one the caller can read); null when it has none. */
		channel: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** Other projects of the org that share one of this project's repositories ("Used by"). */
		usedBy: z.array(z.object({ id: z.string(), key: z.string().nullable(), slug: z.string(), name: z.string(), colour: ProjectColour })),
		org: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
		/** The project's own machine; null when it has none. */
		machine: ProjectHomeMachine.nullable(),
		/** The storage strip: plain files at `<slug>/`, Yard's own under `.yard/`. */
		storage: z.object({ folder: z.string(), yardFolder: z.string(), docs: z.number().int(), prototypes: z.number().int(), apps: z.number().int() }),
		members: z.array(ProjectHomeMember),
		prototypes: counted(ProjectHomeObject),
		items: counted(ProjectHomeItem).extend({ cycle: ProjectHomeCycle.nullable() }),
		docs: counted(ProjectHomeObject),
		worktrees: z.array(ProjectHomeWorktree),
		/** The project's repositories, for "+ Worktree" (`#m-branch-new`). */
		repos: z.array(z.object({ id: z.string(), slug: z.string(), defaultBranch: z.string() })),
		automations: z.array(ProjectHomeAutomation),
		apps: z.array(ProjectHomeApp),
		runs: z.array(ProjectHomeRun),
		run: ProjectRunTargets,
		activity: z.array(ProjectHomeActivity),
	})
	.meta({ id: "ProjectHome" });
export type ProjectHome = z.infer<typeof ProjectHome>;
