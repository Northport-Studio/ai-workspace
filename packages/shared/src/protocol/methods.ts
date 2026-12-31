/**
 * Typed method tables for the runner link. `runnerMethods` are called by the
 * API on a runner; `apiMethods` by a runner on the API. Both sides validate
 * params and results against these schemas.
 *
 * The runner's own method groups live next to this file: `box-methods.ts` (the machine and its boxes),
 * `file-methods.ts` (files, git, docs, clones, conflicts), `check-methods.ts` (tests, monitors, captures),
 * `project-methods.ts` (a project's directory) and `runner-streams.ts` (streams). The records they share are in
 * `runner-refs.ts`. This file stays the barrel: import from it.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { RunnerControlState } from "./control.ts";
import { BoxCliOp, BoxCliProof, BoxCliResult } from "./box-cli.ts";
import { ProjectProgress } from "../contract/agent.ts";
import { StepResult } from "../contract/monitors.ts";
import { BackgroundProcess } from "../contract/agent-events.ts";
import { TestRun } from "../contract/test-runs.ts";
import { hostingApiMethods, hostingEvents, hostingMethods } from "./hosting.ts";
import { hostingDoctorMethods } from "./hosting-doctor.ts";
import { SealedBundle, vaultMethods } from "./vault.ts";
import { actionEvents, actionMethods } from "./actions.ts";
import { remoteEvents, remoteMethods } from "./remote.ts";
import { modsMethods } from "./mods.ts";
import { syncEvents, syncMethods } from "./sync.ts";
import { metaMethods } from "./meta.ts";
import { objectMethods } from "./objects.ts";
import { photoMethods } from "./photos.ts";
import { machineLocalMethods } from "./machine-local.ts";
import { trashMethods } from "./trash.ts";
import { LiveDocRef, liveDocMethods } from "./live-docs.ts";
import { runMoveMethods } from "./run-move.ts";
import { automationMethods } from "./automations.ts";
import { codeMethods } from "./code.ts";
import { Empty } from "./method-helpers.ts";
import { ConflictRecord, LoadState, RootRef, StoppedBy } from "./runner-refs.ts";
import { boxMethods } from "./box-methods.ts";
import { fileMethods } from "./file-methods.ts";
import { checkMethods } from "./check-methods.ts";
import { projectMethods } from "./project-methods.ts";

export * from "./runner-refs.ts";
export * from "./runner-streams.ts";

export const runnerMethods = {
	/** Hosting (protocol 3): the app methods, its settings and the edge's labels. */
	...hostingMethods,
	...hostingDoctorMethods,
	/** The org vault (decision 22): only runners that report `capabilities.vault` know these. */
	...vaultMethods,
	/** Actions (0.52.0+): git on `actions/`, run folders and script steps in the workspace box. */
	...actionMethods,
	/** Remote runs (docs/runner.md → Remote runs): only runners that report `capabilities.remoteRuns` know these. */
	...remoteMethods,
	/** Mods step 3 (0.64.0+): `script` steps and OAuth tokens. */
	...modsMethods,
	/** Sync v2 and layout v2 (link protocol 4, `sync.ts`). */
	...syncMethods,
	/** `.meta` mirrors of the database in bundles (DM23, `meta.ts`). */
	...metaMethods,
	/** Object bundles (plan A3, `objects.ts`). */
	...objectMethods,
	/** The photo indexer (plan A38, `photos.ts`). */
	...photoMethods,
	/** Wake-on-LAN and Reveal on the machine itself (`machine-local.ts`). */
	...machineLocalMethods,
	/** A project's trash (plan A12, `trash.ts`). */
	...trashMethods,
	/** Live docs and canvases (plan A26, A30, A33, A74, `live-docs.ts`). */
	...liveDocMethods,
	/** Moving a live run between machines (DM34, `run-move.ts`). */
	...runMoveMethods,
	/** `.flow` bundles of indexed automations (DM20, `automations.ts`). */
	...automationMethods,
	/** The Code app: worktrees, one combined commit, inline suggestions (plan A18, A19, `code.ts`). */
	...codeMethods,
	/** The runner, its boxes and project homes (`box-methods.ts`). */
	...boxMethods,
	/** Files, git, docs and their history, clones, link previews, conflicts (`file-methods.ts`). */
	...fileMethods,
	/** Tests, mod http steps, monitors, insights, ports, screenshots and recordings (`check-methods.ts`). */
	...checkMethods,
	/** A project's directory, worktrees and checkouts (`project-methods.ts`). */
	...projectMethods,
	"storage.pull": defineMethod(z.object({ root: RootRef, path: z.string(), url: z.string() }), z.object({ size: z.number() })),
	"sync.now": defineMethod(z.object({ workspaceId: z.string() }), z.object({ uploaded: z.number().int(), bytes: z.number() })),
} as const;

export type RunnerMethod = keyof typeof runnerMethods;

/**
 * One bucket request a runner's sync asks to have signed. `copy` is a server-side copy of `from` to `path` (both in
 * this workspace): its URL is a PUT that must carry the answer's `headers`. `delete` removes `path`.
 */
export const SignItem = z.object({ op: z.enum(["put", "get", "copy", "delete"]), path: z.string(), from: z.string().optional(), contentType: z.string().optional() });

export const apiMethods = {
	...hostingApiMethods,
	"api.time": defineMethod(Empty, z.object({ time: z.string() })),
	/**
	 * A browser opened a direct connection to this runner with a ticket: may it? Once per ticket. The API checks the
	 * ticket is for this runner, unused and unexpired, and that its person still has the access it needs.
	 */
	/** `path`: for a file ticket of the workspace root, the file asked for (a tab's files need that tab to be the workspace's). */
	"direct.authorize": defineMethod(z.object({ ticketId: z.string(), path: z.string().max(1000).optional() }), z.object({ ok: z.literal(true) })),
	/** A runner asks for signed bucket URLs for files of a workspace it hosts. The API builds the keys. */
	"storage.sign": defineMethod(
		z.object({ workspaceId: z.string(), items: z.array(SignItem).max(500) }),
		z.object({ urls: z.array(z.object({ path: z.string(), url: z.string(), headers: z.record(z.string(), z.string()).optional() })), configured: z.boolean() }),
	),
	/**
	 * Tokens an agent CLI refreshed during a turn, for the account the turn ran with. `from` is the SHA-256 (hex) of the
	 * bundle the runner was handed (or last delivered): the API stores `bundle` only while that is still what it holds,
	 * so an older turn can never overwrite a newer refresh. `saved` is false when it was not stored for that reason.
	 */
	/**
	 * The `yard` command in a box asks for something (`box-cli.ts`). `workspaceId` and `container` are the box's own,
	 * filled in by the runner from the box it found the request in, never read from the request; `session` is the box
	 * session the API handed to that turn or terminal. The API answers for that person only, in that workspace only.
	 */
	/** `proof` (with the digest of the request's JSON as the box wrote it) stands in for `session`: see `BoxCliProof`. */
	"box.call": defineMethod(
		z.object({ workspaceId: z.string(), container: z.string().nullable(), session: z.string().max(2048).optional(), proof: BoxCliProof.extend({ digest: z.string().regex(/^[0-9a-f]{64}$/) }).optional(), request: BoxCliOp }),
		BoxCliResult,
	),
	"agent.credentials": defineMethod(
		z
			.object({
				accountId: z.string(),
				turnId: z.string().optional(),
				from: z.string().regex(/^[0-9a-f]{64}$/),
				bundle: z.string().min(1).max(8 * 1024 * 1024).optional(),
				/** The refreshed bundle sealed for the turn's `sealTo` vaults, instead of `bundle` (decision 22). */
				sealed: SealedBundle.optional(),
			})
			.refine((p) => !!p.bundle !== !!p.sealed, "bundle or sealed"),
		z.object({ saved: z.boolean() }),
	),
} as const;

export type ApiMethod = keyof typeof apiMethods;

/** Events a runner emits. */
export const runnerEvents = {
	...hostingEvents,
	...actionEvents,
	...remoteEvents,
	...syncEvents,
	/** `stoppedBy` says who stopped it, and `paused` that the runner stopped it under load and starts it again once load is back to normal. */
	"box.status": z.object({ boxId: z.string(), workspaceId: z.string(), container: z.string().nullable(), running: z.boolean(), stoppedBy: StoppedBy.nullable().optional(), paused: z.boolean().optional(), restarted: z.boolean().optional() }),
	/**
	 * The kernel ended a process in a box because the box reached its memory limit (or the machine ran out). `command`
	 * is the bash command it happened in, when the box's hook recorded one; `turnId` the turn running in that box then.
	 */
	"box.oom": z.object({ workspaceId: z.string(), container: z.string().nullable(), at: z.string(), command: z.string().max(400).nullable(), limitBytes: z.number().nullable(), peakBytes: z.number().nullable(), turnId: z.string().nullable() }),
	/**
	 * A box's container ended without the runner stopping it (the host's OOM killer, the Docker daemon, a `docker kill` on
	 * the machine): everything in it ended. `oomKilled` is Docker's `State.OOMKilled`; `turnId` the turn running there.
	 */
	"box.exited": z.object({ workspaceId: z.string(), container: z.string().nullable(), at: z.string(), exitCode: z.number().int().nullable(), oomKilled: z.boolean().nullable(), turnId: z.string().nullable() }),
	/** A step of a `monitor.run` call finished (live progress; the call's result is what counts). */
	"monitor.step": z.object({ workspaceId: z.string(), runId: z.string(), step: StepResult }),
	/** An update waits for the runner to be idle, or no longer does (0.30.0+). Sent when it changes and, while one waits, on every connection. */
	"runner.updatePending": z.object({ pending: z.boolean() }),
	/** The owner changed the local control level or paused/resumed the machine (`protocol/control.ts`). */
	"runner.control": RunnerControlState,
	/** The org's quota usage on this runner changed (a box or app started, stopped or was resized), or its limits did. */
	"runner.quota": z.object({
		orgId: z.string(),
		used: z.object({ boxes: z.number().int(), apps: z.number().int(), cpu: z.number(), memoryMb: z.number() }),
		limit: z.object({ boxes: z.number().int().optional(), apps: z.number().int().optional(), cpu: z.number().optional(), memoryMb: z.number().optional() }),
	}),
	/** The machine's disk (the volume its homes are on): on connect, then every 10 minutes. Since 0.71.0. */
	"runner.disk": z.object({ totalBytes: z.number().min(0), freeBytes: z.number().min(0), at: z.string() }),
	/** The load gate changed state (`load.ts`). */
	"runner.load": z.object({ state: LoadState, cpuPercent: z.number().nullable(), memPercent: z.number().nullable(), running: z.number().int(), queued: z.number().int() }),
	"fs.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), paths: z.array(z.string()) }),
	"git.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), repo: z.string().nullable() }),
	/** How far a primary clone is (`repo.ensure`): git's phase and percent, at most every two seconds. Since 0.51.0. */
	"repo.progress": z.object({ workspaceId: z.string(), repo: z.string(), phase: z.enum(["receiving", "resolving", "checkout", "lfs"]), percent: z.number().int().min(0).max(100) }),
	"canvas.dirty": z.object({ workspaceId: z.string(), container: z.string().nullable(), sheet: z.string().nullable().default(null), changes: z.array(z.string()), blocks: z.number().int() }),
	/** A document changed on the runner (a file was edited on disk). Base64 Yjs update. */
	"doc.update": z.object({ workspaceId: z.string(), container: z.string().nullable(), sheet: z.string().nullable().default(null), live: LiveDocRef.optional(), update: z.string() }),
	"history.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), sheet: z.string().nullable().default(null), head: z.string() }),
	/**
	 * The processes a finished turn left in its box changed: one started, exited or was stopped. `processes` is every
	 * one the turn left, ended ones included; once none runs, this is the last report for the turn.
	 */
	"agent.background": z.object({ workspaceId: z.string(), container: z.string().nullable(), turnId: z.string(), processes: z.array(BackgroundProcess) }),
	/**
	 * A test run in a box changed: it started, counted another test, failed one, went quiet or ended. `run` is the
	 * whole run each time. From a command run through `yard run` (`origin: "agent"`), or a suite of `tests.run`
	 * (`compare` in a project's box, `baseline` or `base` in the workspace's). Since 0.25.0.
	 */
	"tests.progress": z.object({ workspaceId: z.string(), container: z.string().nullable(), run: TestRun }),
	/** A project's `.yard/progress.md` changed on disk (parsed; null when it was removed or cannot be read). */
	"container.progress": z.object({ workspaceId: z.string(), container: z.string(), progress: ProjectProgress.nullable() }),
	/** A project's `.yard/report.md` changed on disk (`readReport`; null when it was removed, is empty or cannot be read). */
	"container.report": z.object({ workspaceId: z.string(), container: z.string(), report: z.string().nullable() }),
	"sync.done": z.object({ workspaceId: z.string(), at: z.string(), uploaded: z.number().int() }),
	/** The runner found a mapped workspace whose home is gone. */
	"workspace.homeMissing": z.object({ workspaceId: z.string() }),
	"conflict.opened": z.object({ workspaceId: z.string(), conflict: ConflictRecord }),
	/** `resolution` is how it was settled, or `superseded` when a newer version of the same change replaced it. */
	"conflict.resolved": z.object({ workspaceId: z.string(), id: z.string(), resolution: z.enum(["ours", "theirs", "both", "merged", "superseded"]), by: z.string().nullable() }),
} as const;

export type RunnerEvent = keyof typeof runnerEvents;
