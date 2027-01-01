/** Remote runs (docs/runner.md → Remote runs): what a project needs, the runners that could meet it, and its runs. */
import { z } from "zod";
import { Need, RemoteRunApproval, RemoteRunChoice, RemoteRunState, RunnerNeedState } from "../needs.ts";
import { RunnerKind } from "./runner.ts";

/** A runner of the org as the picker shows it for a project's need. */
export const RemoteRunner = z
	.object({
		id: z.string(),
		name: z.string(),
		kind: RunnerKind,
		online: z.boolean(),
		state: RunnerNeedState,
		/** What it lacks for the need (`missing`), in words. */
		missing: z.array(z.string()),
		/** How its owner fixes `missing` when detection may have missed it (a direct-mode runner's GPU or desktop session), in words. */
		fix: z.string().nullable().optional(),
		/** When a probe or run last proved it, while that still counts. */
		confirmedAt: z.string().nullable(),
		/** "macOS · direct", "Linux · docker": what it runs commands on. */
		platform: z.string(),
		/** Too old to take remote runs: it must be updated first. */
		outdated: z.boolean(),
		/** Whether the workspace allows it: for every project, for this project only, or not (Connect allows it). */
		allowed: z.enum(["workspace", "project"]).nullable(),
		/** What its spec line says: "36 CPU · 251 GB". */
		spec: z.string(),
	})
	.meta({ id: "RemoteRunner" });
export type RemoteRunner = z.infer<typeof RemoteRunner>;

export const RemoteRunDto = z
	.object({
		id: z.string(),
		containerId: z.string(),
		runnerId: z.string().nullable(),
		runnerName: z.string(),
		needKey: z.string(),
		command: z.string(),
		state: RemoteRunState,
		exitCode: z.number().int().nullable(),
		error: z.string().nullable(),
		probe: z.boolean(),
		/** Files returned, under `.yard/remote/<id>/` of the project. */
		artifacts: z.array(z.object({ path: z.string(), size: z.number().int() })),
		/** PNGs it returned, as copied to the project's `.yard/screenshots/`. */
		screenshots: z.array(z.string()),
		startedBy: z.string().nullable(),
		createdAt: z.string(),
		finishedAt: z.string().nullable(),
		/** The permission it ran (or waits) under, with what the prompt showed; null on runs from before the prompt. */
		approval: RemoteRunApproval.nullable().optional(),
	})
	.meta({ id: "RemoteRun" });
export type RemoteRunDto = z.infer<typeof RemoteRunDto>;

export const RemoteRunLog = z.object({ run: RemoteRunDto, lines: z.array(z.string()), total: z.number().int() }).meta({ id: "RemoteRunLog" });
export type RemoteRunLog = z.infer<typeof RemoteRunLog>;

export const ProjectNeeds = z
	.object({
		need: Need.nullable(),
		needKey: z.string().nullable(),
		needLabel: z.string().nullable(),
		/** The workspace's own runner meets the need: nothing has to run elsewhere. */
		metHere: z.boolean(),
		/** The runner `yard remote run` uses; null: none picked (or it was deleted). */
		chosen: z.object({ id: z.string(), name: z.string() }).nullable(),
		runners: z.array(RemoteRunner),
		/** The viewer may pick a runner and start runs (an editor of the workspace). */
		canChoose: z.boolean(),
	})
	.meta({ id: "ProjectNeeds" });
export type ProjectNeeds = z.infer<typeof ProjectNeeds>;

/** Picks (and allows) the runner remote runs go to. `scope`: allow it for the whole workspace, or this project only. */
export const ChooseRemoteRunnerBody = z.object({ runnerId: z.string().nullable(), scope: z.enum(["workspace", "project"]).default("workspace") }).meta({ id: "ChooseRemoteRunnerBody" });

/** A runner a workspace allows besides its home runner (Workspace settings → Runners). */
export const WorkspaceRunnerAllowance = z
	.object({
		runner: RemoteRunner,
		/** Set: allowed for that project only. */
		containerId: z.string().nullable(),
		containerTitle: z.string().nullable(),
		source: z.enum(["settings", "chat", "connect"]),
		addedBy: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "WorkspaceRunnerAllowance" });
export type WorkspaceRunnerAllowance = z.infer<typeof WorkspaceRunnerAllowance>;

export const WorkspaceRunners = z
	.object({
		/** The runner holding the workspace's files and containers. */
		home: RemoteRunner.nullable(),
		allowed: z.array(WorkspaceRunnerAllowance),
		/** Runners the viewer could allow here: the organization's, official ones and their own. */
		candidates: z.array(RemoteRunner),
		/** The viewer may allow and remove runners (an editor of the workspace). */
		canEdit: z.boolean(),
	})
	.meta({ id: "WorkspaceRunners" });
export type WorkspaceRunners = z.infer<typeof WorkspaceRunners>;

export const AllowWorkspaceRunnerBody = z.object({ containerId: z.string().max(64).nullable().default(null) }).meta({ id: "AllowWorkspaceRunnerBody" });
export const StartRemoteRunBody = z
	.object({ command: z.string().trim().max(4096).default(""), probe: z.boolean().default(false), runnerId: z.string().optional(), timeoutMinutes: z.number().int().min(1).max(120).optional() })
	.refine((b) => b.probe || b.command.length > 0, "a command, or probe: true")
	.meta({ id: "StartRemoteRunBody" });

/** An answer to a remote run's permission prompt. */
export const DecideRemoteRunBody = z.object({ choice: RemoteRunChoice }).meta({ id: "DecideRemoteRunBody" });

/** Remote runs waiting for the caller's answer in an organization (Machines, the Inbox thread). */
export const PendingRemoteRuns = z.object({ runs: z.array(RemoteRunDto) }).meta({ id: "PendingRemoteRuns" });
export type PendingRemoteRuns = z.infer<typeof PendingRemoteRuns>;

/** A standing answer ("Always for this project" / "Always on this computer"), as Machines lists and revokes them. */
export const RemoteRunGrant = z
	.object({
		id: z.string(),
		runnerId: z.string().nullable(),
		runnerName: z.string(),
		workspaceId: z.string(),
		workspaceName: z.string(),
		containerId: z.string().nullable(),
		containerTitle: z.string().nullable(),
		choice: z.enum(["project", "computer"]),
		by: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "RemoteRunGrant" });
export type RemoteRunGrant = z.infer<typeof RemoteRunGrant>;
export const RemoteRunGrants = z.object({ grants: z.array(RemoteRunGrant) }).meta({ id: "RemoteRunGrants" });
export type RemoteRunGrants = z.infer<typeof RemoteRunGrants>;
