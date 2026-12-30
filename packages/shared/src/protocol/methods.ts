/**
 * Typed method tables for the runner link. `runnerMethods` are called by the
 * API on a runner; `apiMethods` by a runner on the API. Both sides validate
 * params and results against these schemas.
 */
import { z } from "zod";
import { defineMethod, RunnerCapabilities } from "./link.ts";
import { RequestedBy, RunnerControlState } from "./control.ts";
import { BoxCliOp, BoxCliProof, BoxCliResult } from "./box-cli.ts";
import { ProjectProgress } from "../contract/agent.ts";
import { ContextManifestEntry } from "../contract/context.ts";
import { FlowRunResult, FlowStep, InsightResult, InsightSslMode, StepResult } from "../contract/monitors.ts";
import { RUN_FORMATS } from "../tests/types.ts";
import { AgentProvider, BackgroundProcess } from "../contract/agent-events.ts";
import { TestRun, TestRunDir } from "../contract/test-runs.ts";
import { BoxPort } from "../contract/previews.ts";
import { TerminalCwd } from "../contract/workspace.ts";
import { hostingApiMethods, hostingEvents, hostingMethods } from "./hosting.ts";
import { hostingDoctorMethods } from "./hosting-doctor.ts";
import { SealedBundle, SealedValue, SealTarget, vaultMethods } from "./vault.ts";
import { actionEvents, actionMethods } from "./actions.ts";
import { RemoteSessionParams, remoteEvents, remoteMethods } from "./remote.ts";
import { modsMethods } from "./mods.ts";
import { syncEvents, syncMethods, syncStreams } from "./sync.ts";
import { metaMethods } from "./meta.ts";
import { objectMethods } from "./objects.ts";
import { photoMethods } from "./photos.ts";
import { trashMethods } from "./trash.ts";
import { LiveDocRef, liveDocMethods } from "./live-docs.ts";
import { runMoveMethods, runMoveStreams } from "./run-move.ts";
import { automationMethods } from "./automations.ts";
import { codeMethods } from "./code.ts";

/** Where a path is rooted inside a workspace home. */
export const RootRef = z.object({
	workspaceId: z.string(),
	/** `repo` is a primary clone under `~/repos`; `worktree` is a container's checkout of one. */
	scope: z.enum(["workspace", "container", "worktree", "repo"]),
	/** Container slug, for `container` and `worktree`. */
	container: z.string().optional(),
	/** Repo slug, for `worktree` and `repo`. */
	repo: z.string().optional(),
});
export type RootRef = z.infer<typeof RootRef>;

export const WorkspaceAccount = z.object({
	workspaceId: z.string(),
	orgId: z.string(),
	user: z.string(),
	group: z.string(),
	uid: z.number().int(),
	gid: z.number().int(),
	home: z.string(),
});
export type WorkspaceAccount = z.infer<typeof WorkspaceAccount>;

export const FsEntry = z.object({
	path: z.string(),
	name: z.string(),
	dir: z.boolean(),
	size: z.number(),
	mtimeMs: z.number(),
});
export type FsEntry = z.infer<typeof FsEntry>;

export const GitAuthor = z.object({ name: z.string(), email: z.string() });
export type GitAuthor = z.infer<typeof GitAuthor>;

/**
 * A GitHub token for one git command, never persisted on the runner. `host` is the only host `askpass.sh` hands it to
 * (the API's GitHub host). `url` is the repository's URL as the API stores it: an authenticated fetch goes there, never
 * to `origin`, which the box can point anywhere. The runner refuses a fetch that carries a token without it.
 */
export const GitAuth = z.object({ token: z.string(), username: z.string().optional(), host: z.string().max(255).optional(), url: z.string().max(500).optional() });

export const GitCommit = z.object({
	sha: z.string(),
	short: z.string(),
	message: z.string(),
	author: z.string(),
	email: z.string(),
	date: z.string(),
});
export type GitCommit = z.infer<typeof GitCommit>;

export const GitFileChange = z.object({
	path: z.string(),
	status: z.enum(["A", "M", "D", "R", "U"]),
	additions: z.number().int(),
	deletions: z.number().int(),
	binary: z.boolean(),
});
export type GitFileChange = z.infer<typeof GitFileChange>;

/** A git operation left half done in a checkout: it has to be finished or aborted before anything else. */
export const GitOperation = z.enum(["merge", "rebase", "cherry_pick", "revert"]);
export type GitOperation = z.infer<typeof GitOperation>;

export const GitStatus = z.object({
	branch: z.string().nullable(),
	head: z.string().nullable(),
	dirty: z.number().int(),
	/** Against the branch's own upstream. */
	ahead: z.number().int(),
	behind: z.number().int(),
	upstream: z.string().nullable(),
	additions: z.number().int(),
	deletions: z.number().int(),
	/** Against the base asked for (`origin/main`); 0 when none was. A runner from before this sends neither. */
	aheadBase: z.number().int().default(0),
	behindBase: z.number().int().default(0),
	operation: GitOperation.nullable().default(null),
	/** Files with unresolved conflicts, while an operation is half done. */
	conflicted: z.array(z.string()).default([]),
});
export type GitStatus = z.infer<typeof GitStatus>;

const Empty = z.object({});
const OkResult = z.object({ ok: z.literal(true) });

/** A sheet id as it travels on the link (see `SheetId` in the canvas model): it becomes a directory name, `~/sheets/<id>/`. */
const SheetRef = z.string().regex(/^sht_[0-9a-z]{26}$/);

/** A path from the workspace home, as a plan names it; a directory ends in `/`. Checked again by the runner's jail. */
const PlanPath = z
	.string()
	.min(1)
	.max(500)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.replace(/\/$/, "").split("/").every((part) => part !== "" && part !== "." && part !== ".."), "must be a relative path inside the workspace");

export { ContextManifestEntry } from "../contract/context.ts";

/**
 * What a project gets of a context plan (`ContextPlan`): the blocks to link onto its canvas, from the sheet each is
 * on (each brings its own files: a note's text, an upload, a prototype's round), the other files to copy to the same
 * path in the project's directory (a doc's file, an upload a comment attaches), the files Yard writes for things
 * that have none, and the manifest of it all (`.yard/context.json`).
 */
export const ProjectPlan = z.object({
	blocks: z.array(z.object({ sheet: SheetRef.nullable(), ids: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(400) })).max(60),
	files: z.array(PlanPath).max(400),
	generated: z.array(z.object({ path: PlanPath, text: z.string().max(400_000) })).max(100),
	manifest: z.array(ContextManifestEntry).max(600),
});
export type ProjectPlan = z.infer<typeof ProjectPlan>;

/**
 * A canvas document: the workspace's (its first sheet), another sheet of the workspace canvas (`sheet`), or one
 * container's.
 */
export const DocRef = z.object({
	workspaceId: z.string(),
	container: z.string().nullable().default(null),
	sheet: SheetRef.nullable().default(null),
	/** A live doc or canvas of the workspace (`live-docs@1`): its own Yjs document, not the workspace's. */
	live: LiveDocRef.optional(),
});
/** `sheet` may be left out: the workspace canvas or a project. */
export type DocRef = Omit<z.infer<typeof DocRef>, "sheet"> & { sheet?: string | null };

/** A Yard user id as the runner takes it for a member uid: it becomes part of a POSIX account name. */
export const MemberId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const BoxRef = z.object({ workspaceId: z.string(), container: z.string().optional() });
export type BoxRef = z.infer<typeof BoxRef>;

/** Who made one side of a conflict: a person, an agent, a project (its canvas or files), or something that changed the file on disk. */
export const ConflictActor = z.object({
	kind: z.enum(["person", "agent", "project", "disk"]),
	name: z.string().max(200),
	userId: z.string().optional(),
	/** Project slug, for `project` (and an agent working in one). */
	container: z.string().optional(),
	containerId: z.string().optional(),
});
export type ConflictActor = z.infer<typeof ConflictActor>;

/**
 * Two writers changed one file from the same starting point and their
 * changes could not be merged. `ours` is what is in the file now (it stays
 * there until someone decides), `theirs` the version that arrived and is
 * kept aside; `base` the version both started from, when it is known.
 */
export const ConflictRecord = z.object({
	id: z.string(),
	workspaceId: z.string(),
	/** Where the file is: a project's slug, or null for the workspace. */
	container: z.string().nullable(),
	path: z.string(),
	/** What people call it: a note's title. Null for files, which go by their name. */
	title: z.string().max(200).nullable().optional(),
	kind: z.enum(["text", "image", "binary"]),
	/**
	 * What brought the other version: saving a file, "Take into workspace", copying files back, the canvas and a file
	 * on disk, or another machine's copy (sync v2, both changed apart).
	 */
	source: z.enum(["save", "sync-back", "transfer", "canvas", "sync"]),
	/** The canvas block that shows the file (a note, an image), when there is one. */
	blockId: z.string().nullable(),
	ours: ConflictActor,
	theirs: ConflictActor,
	hasBase: z.boolean(),
	createdAt: z.string(),
});
export type ConflictRecord = z.infer<typeof ConflictRecord>;

/** How a conflict is settled: keep one side, keep both (the other one under a second name), or the merged text. */
export const ConflictResolution = z.union([z.object({ pick: z.enum(["ours", "theirs", "both"]) }), z.object({ content: z.string().max(4 * 1024 * 1024) })]);
export type ConflictResolution = z.infer<typeof ConflictResolution>;

/** What a write that could have collided did: merged with the other writer's changes, or left a conflict. */
const Reconciled = { merged: z.number().int().optional(), conflicts: z.array(ConflictRecord).optional() };

/** Who stopped a box: a person (never started again by itself) or the runner (idle, or paused under load). */
export const StoppedBy = z.enum(["user", "system"]);
export type StoppedBy = z.infer<typeof StoppedBy>;

/**
 * The runner's load gate (since runner 0.12.0): above either threshold new agent turns wait in its queue; they start
 * again once both are below `threshold - hysteresis`. Percentages of the machine's CPU and memory.
 */
export const LoadPolicy = z.object({
	cpuThreshold: z.number().int().min(10).max(100),
	memoryThreshold: z.number().int().min(10).max(100),
	hysteresis: z.number().int().min(0).max(50),
	/** A turn that waited this long ends with an error; null waits as long as it takes. */
	maxQueueWaitMinutes: z.number().int().min(1).max(10_080).nullable(),
	/** At `critical`, stop idle boxes early (and start them again once load is back to normal). */
	autoPauseIdleBoxes: z.boolean(),
	/** While more turns wait than may run, a box whose turn ended is stopped after this long instead of the usual idle time. */
	busyIdleMinutes: z.number().int().min(1).max(1440),
});
export type LoadPolicy = z.infer<typeof LoadPolicy>;
export const DEFAULT_LOAD_POLICY: LoadPolicy = { cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10, maxQueueWaitMinutes: null, autoPauseIdleBoxes: true, busyIdleMinutes: 5 };

export const LoadState = z.enum(["ok", "pressured", "critical"]);
export type LoadState = z.infer<typeof LoadState>;

/** One test command as the runner ran it. `ok: false` means its output could not be read: no result. */
export const TestsRunCommand = z.object({
	name: z.string(),
	exit: z.number().int().nullable(),
	ok: z.boolean(),
	failures: z.array(z.object({ kind: z.enum(["test", "type"]), file: z.string(), name: z.string() })),
	oomKilled: z.boolean(),
	why: z.string().nullable(),
	/** The last 4 KB of its output. */
	tail: z.string(),
});
export type TestsRunCommand = z.infer<typeof TestsRunCommand>;

export const TestsRunResult = z.object({
	/** The commit that was run, and whether the checkout had uncommitted changes. */
	head: z.string().nullable(),
	dirty: z.boolean(),
	/** `mergeBranch` did not merge cleanly onto `checkout.sha`; nothing was run. */
	conflict: z.boolean(),
	/** The setup command failed; nothing else was run. */
	setupFailed: z.object({ exit: z.number().int().nullable(), oomKilled: z.boolean(), why: z.string(), tail: z.string() }).nullable(),
	commands: z.array(TestsRunCommand),
});
export type TestsRunResult = z.infer<typeof TestsRunResult>;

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
	"runner.info": defineMethod(Empty, RunnerCapabilities),
	/** A new token for this runner: it saves it to its config and uses it from the next connection on. The API revokes the old one once this answers. */
	"runner.rotateToken": defineMethod(z.object({ token: z.string().min(16).max(200) }), z.object({ ok: z.literal(true), fromEnv: z.boolean() })),
	/** How many agent turns run at once (null: the runner's own setting). Applies at once: waiting turns that now fit start. Answers the limit in force. */
	"runner.setConcurrency": defineMethod(z.object({ agentConcurrency: z.number().int().min(1).max(64).nullable() }), z.object({ agentConcurrency: z.number().int() })),
	/** The load gate's settings (`load.ts`). Applies at once; answers the policy in force. Not saved on the machine: the API sends it again with every turn. */
	"runner.setLoadPolicy": defineMethod(LoadPolicy, LoadPolicy),
	/** Install the newest build the API serves and restart into it. Answers once the new executable is in place; the runner leaves the link a moment later. */
	/**
	 * `force`: update even while turns, terminals or background work run (they stop; the API carries the turns on afterwards). Without it a busy runner refuses (`runner_busy`).
	 * `whenIdle` (0.30.0+): a busy runner records a pending update and answers `{ pending: true }`; it installs once nothing holds a box. Asked again without it, the pending update is dropped and this one runs as usual.
	 */
	"runner.update": defineMethod(
		z.object({ force: z.boolean().optional(), whenIdle: z.boolean().optional() }),
		z.union([z.object({ from: z.string(), to: z.string(), restart: z.enum(["service", "container", "self"]) }), z.object({ pending: z.literal(true) })]),
	),
	/** Restart the runner on the build it has, without installing anything. `force`: restart even while work runs (it stops; the API carries the turns on afterwards). Without it a busy runner refuses (`runner_busy`). */
	"runner.restart": defineMethod(z.object({ force: z.boolean().optional() }), z.object({ restart: z.enum(["service", "container", "self"]) })),
	/** Drops an update waiting for the runner to be idle (0.30.0+). `cancelled`: there was one. */
	"runner.cancelUpdate": defineMethod(Empty, z.object({ cancelled: z.boolean() })),
	/** What holds the runner's boxes now, oldest first: what an update would stop. */
	"runner.busyWork": defineMethod(
		Empty,
		z.object({
			work: z.array(z.object({ kind: z.enum(["turn", "cli", "background", "screenshot", "export"]), workspaceId: z.string().optional(), container: z.string().nullable().optional(), turnId: z.string().optional(), since: z.string() })),
		}),
	),

	/** `gpu` records whether this workspace's boxes get the machine's GPU; changing it restarts them. */
	"workspace.provision": defineMethod(
		z.object({
			workspaceId: z.string(),
			orgId: z.string(),
			gpu: z.boolean().optional(),
			/** The boxes get the machine's `/dev/kvm` (an Android emulator). Changing it restarts them. Omitted: left as it is. Since 0.40.0. */
			kvm: z.boolean().optional(),
			/** "Docker inside containers": the workspace's boxes reach a Docker sidecar of its own (Sysbox). Changing it restarts them. Omitted: left as it is. Since 0.19.0. */
			docker: z.boolean().optional(),
			/** Ceilings for each of the workspace's boxes; changing them restarts the boxes. Omitted: left as they are. `shmMb`: `/dev/shm` (null: 1 GB, at most half the memory). */
			limits: z.object({ cpus: z.number().nullable(), memoryMb: z.number().nullable(), shmMb: z.number().nullable().optional() }).optional(),
			/** Projects whose box has limits of its own, by slug (each null field: the workspace's); the whole set. Changing one restarts that project's box. Omitted: left as they are. Since 0.19.0. */
			projects: z.record(z.string(), z.object({ cpus: z.number().nullable(), memoryMb: z.number().nullable(), shmMb: z.number().nullable() })).optional(),
			/** What the boxes call themselves (`hostname`): the workspace's slug. */
			hostname: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
			/** Who caused it (local control: a runner at `approved` asks its owner about a workspace it has not seen). */
			requestedBy: RequestedBy.optional(),
		}),
		WorkspaceAccount,
	),
	/** What the workspace's boxes use right now, and how much disk its directories take. */
	"workspace.usage": defineMethod(
		z.object({ workspaceId: z.string(), containers: z.array(z.string()).max(200) }),
		z.object({
			supported: z.boolean(),
			boxes: z.array(z.object({ container: z.string().nullable(), running: z.boolean(), cpuPercent: z.number().nullable(), memBytes: z.number().nullable(), memLimitBytes: z.number().nullable(), netRxBytes: z.number().nullable(), netTxBytes: z.number().nullable(), pids: z.number().nullable(), memPeakBytes: z.number().nullable().default(null) })),
			gpu: z.array(z.object({ name: z.string(), utilPercent: z.number(), memUsedBytes: z.number(), memTotalBytes: z.number() })),
			disk: z.object({ totalBytes: z.number(), workspaceBytes: z.number(), reposBytes: z.number(), archivedBytes: z.number(), projects: z.array(z.object({ slug: z.string(), bytes: z.number() })), archived: z.array(z.object({ slug: z.string(), bytes: z.number() })) }),
		}),
	),
	/** Stops the workspace's box and every project's. Each starts again, with current settings, when next used. Boxes with a terminal or an agent turn in them are left alone unless `force`. */
	"workspace.stopBoxes": defineMethod(z.object({ workspaceId: z.string(), force: z.boolean().default(false), by: StoppedBy.optional() }), z.object({ stopped: z.number().int(), skipped: z.number().int() })),
	"box.processes": defineMethod(BoxRef, z.object({ supported: z.boolean(), processes: z.array(z.object({ pid: z.number().int(), user: z.string(), elapsed: z.string(), rssBytes: z.number(), command: z.string() })) })),
	"box.kill": defineMethod(BoxRef.extend({ pid: z.number().int().min(2) }), OkResult),
	/**
	 * A check run borrows memory (`yard run --memory`): the box's limit is raised in place to `memoryMb` while it runs,
	 * when the machine has room. Null releases one raise; the last one puts the workspace's limit back. Runner 0.16.0+.
	 */
	"box.memory": defineMethod(
		z.object({ workspaceId: z.string(), container: z.string().nullable(), memoryMb: z.number().int().min(256).max(4_194_304).nullable() }),
		z.object({ applied: z.boolean(), memoryMb: z.number().nullable(), reason: z.enum(["no_headroom", "no_limit", "unsupported", "not_running", "failed"]).optional(), message: z.string() }),
	),
	/**
	 * Watches again the processes these finished turns left in the box (after a restart, of the runner or the API):
	 * each turn is reported with `agent.background` once, and on every change until all its processes ended. A turn
	 * with nothing left is reported with an empty list. Since 0.15.0.
	 */
	"agent.background.watch": defineMethod(BoxRef.extend({ turnIds: z.array(z.string()).max(100) }), OkResult),
	/**
	 * Stops a process a finished turn left in the box (and what runs below it): SIGTERM, then SIGKILL after a grace
	 * period. Only a process that still carries that turn's tags is touched. Without `pid`, every process of the turn.
	 * `by`: who asked, as the chat names them. Since 0.15.0.
	 */
	"agent.background.stop": defineMethod(BoxRef.extend({ turnId: z.string(), pid: z.number().int().min(2).optional(), by: z.string().max(200).optional() }), z.object({ stopped: z.number().int() })),
	/** Puts an archived workspace back: provisions it and, when this runner still has its archived home, moves that back in. */
	"workspace.unarchive": defineMethod(z.object({ workspaceId: z.string(), orgId: z.string() }), z.object({ restored: z.boolean() })),
	/** Brings back a workspace whose home vanished while it stayed mapped: the runner's newest archived copy, else an empty home. `backupExpected`: a bucket copy exists, so a recreated home uploads nothing until `workspace.restore` refilled it. */
	"workspace.recover": defineMethod(z.object({ workspaceId: z.string(), orgId: z.string(), backupExpected: z.boolean() }), z.object({ source: z.enum(["present", "archive", "empty"]) })),
	/**
	 * Starts a workspace's files again: whatever is left of its home moves to `<dataDir>/trash` (never deleted), and an
	 * empty home is provisioned for the same account. `trashed`: where the old home went, null when there was none.
	 * The API then syncs its repositories and remakes its projects. Since 0.51.0.
	 */
	"workspace.resetFiles": defineMethod(z.object({ workspaceId: z.string(), orgId: z.string() }), z.object({ trashed: z.string().nullable() })),
	/** Every workspace that has a home on this runner, so the API can tell it which ones have since moved away. */
	"workspace.list": defineMethod(Empty, z.object({ workspaceIds: z.array(z.string()) })),
	"workspace.status": defineMethod(z.object({ workspaceId: z.string() }), z.object({ provisioned: z.boolean(), account: WorkspaceAccount.nullable(), homeMissing: z.boolean().default(false) })),

	"box.ensure": defineMethod(BoxRef.extend({ gpu: z.boolean().optional(), kvm: z.boolean().optional() }), z.object({ boxId: z.string(), running: z.boolean() })),
	/** `by: "user"`: a person stopped it, so the runner never starts it again by itself (only the next turn or terminal does). */
	"box.stop": defineMethod(BoxRef.extend({ by: StoppedBy.optional() }), OkResult),
	"box.status": defineMethod(BoxRef, z.object({ boxId: z.string(), running: z.boolean() })),
	/** A person stopped this box's work (a project's Stop): if the runner paused the box under load, it stays down until something needs it. A running box is left alone. Since 0.12.0. */
	"box.userStopped": defineMethod(BoxRef, OkResult),

	"fs.list": defineMethod(
		z.object({ root: RootRef, path: z.string().default(""), recursive: z.boolean().default(false), includeHidden: z.boolean().default(false) }),
		z.object({ entries: z.array(FsEntry), truncated: z.boolean() }),
	),
	"fs.stat": defineMethod(z.object({ root: RootRef, path: z.string() }), z.object({ exists: z.boolean(), entry: FsEntry.nullable() })),
	"fs.read": defineMethod(
		z.object({ root: RootRef, path: z.string(), maxBytes: z.number().int().optional(), encoding: z.enum(["auto", "base64"]).default("auto") }),
		z.object({ content: z.string(), encoding: z.enum(["utf8", "base64"]), size: z.number(), truncated: z.boolean() }),
	),
	/**
	 * `base` is the text the writer started from. When the file changed since, the two edits are merged; when they
	 * cannot be, the file is left as it is and the content is kept in a conflict (`conflicts`), so nothing is lost.
	 */
	"fs.write": defineMethod(
		z.object({ root: RootRef, path: z.string(), content: z.string(), encoding: z.enum(["utf8", "base64"]).default("utf8"), base: z.string().optional(), actor: ConflictActor.optional() }),
		z.object({ size: z.number(), ...Reconciled }),
	),
	"fs.mkdir": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.move": defineMethod(z.object({ root: RootRef, from: z.string(), to: z.string() }), OkResult),
	"fs.remove": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.grep": defineMethod(
		z.object({ root: RootRef, query: z.string().min(1).max(200), maxResults: z.number().int().default(200) }),
		z.object({ matches: z.array(z.object({ path: z.string(), line: z.number().int(), text: z.string() })), truncated: z.boolean() }),
	),

	"git.status": defineMethod(z.object({ root: RootRef, base: z.string().optional() }), GitStatus),
	/** `path`: only the commits that changed it (a file's or a folder's versions, `files-versions@1`). */
	"git.log": defineMethod(z.object({ root: RootRef, limit: z.number().int().default(50), range: z.string().optional(), path: z.string().min(1).max(1000).optional() }), z.object({ commits: z.array(GitCommit) })),
	"git.files": defineMethod(z.object({ root: RootRef }), z.object({ files: z.array(z.string()), truncated: z.boolean() })),
	/** A file as it is at a ref (`git show <ref>:<path>`), read through the box. Binary or too large comes back without text. */
	"git.show": defineMethod(z.object({ root: RootRef, ref: z.string().max(300), path: z.string().max(1000) }), z.object({ exists: z.boolean(), text: z.string().nullable(), size: z.number().int(), truncated: z.boolean(), sha: z.string().nullable() })),
	/**
	 * Moves a follow-up branch (`git rebase --onto <onto> <upstream>`). Clean: it is pushed with `--force-with-lease` to
	 * that branch alone, when it was on the remote. On a conflict the rebase is aborted and the files are answered.
	 */
	"git.rebaseFollowUp": defineMethod(
		z.object({ root: RootRef, onto: z.string().max(300), upstream: z.string().max(100), branch: z.string().max(300), author: GitAuthor, auth: GitAuth, url: z.string().max(500) }),
		z.object({ result: z.enum(["rebased", "up_to_date", "conflict", "busy"]), head: z.string().nullable(), files: z.array(z.string()), pushed: z.boolean() }),
	),
	"git.diffFiles": defineMethod(z.object({ root: RootRef, target: z.string() }), z.object({ files: z.array(GitFileChange) })),
	"git.diff": defineMethod(
		z.object({ root: RootRef, target: z.string(), path: z.string().optional(), maxLines: z.number().int().default(3000) }),
		z.object({ diff: z.string(), truncated: z.boolean() }),
	),
	"git.commit": defineMethod(z.object({ root: RootRef, message: z.string(), author: GitAuthor }), z.object({ sha: z.string().nullable() })),
	"git.revert": defineMethod(z.object({ root: RootRef, sha: z.string(), author: GitAuthor }), z.object({ sha: z.string() })),
	"git.discard": defineMethod(z.object({ root: RootRef, paths: z.array(z.string()) }), OkResult),
	/**
	 * Takes one hunk of a diff back out of the working tree (`git apply -R`), nothing committed. `hunk` is the hunk as
	 * `git diff` printed it, from its `@@` line on; the runner writes the file header itself, so it touches `path` only.
	 * Refused with `hunk_stale` when the file no longer has that change.
	 */
	"git.revertHunk": defineMethod(z.object({ root: RootRef, path: z.string().max(1000), hunk: z.string().max(4_000_000) }), OkResult),
	/** `url` is the repository's URL as the API stores it: the push goes there, never to whatever `origin` says now. */
	"git.push": defineMethod(z.object({ root: RootRef, auth: GitAuth, url: z.string().max(500), branch: z.string().optional() }), z.object({ branch: z.string() })),
	/** Refreshes `origin/*` of a checkout; nothing in the tree moves. */
	"git.fetch": defineMethod(z.object({ root: RootRef, auth: GitAuth.optional() }), OkResult),
	/** Fetches, then fast-forwards the branch to its upstream. A diverged branch is left alone (`upstream_diverged`). */
	"git.pull": defineMethod(z.object({ root: RootRef, auth: GitAuth.optional() }), z.object({ updated: z.boolean(), head: z.string().nullable() })),
	/**
	 * Fetches, then merges the base into the branch, renumbering clashing drizzle migrations. On a conflict the merge is
	 * aborted and the conflicted files are answered; with `keep` it is left half done, for resolving by hand.
	 */
	"git.updateFromBase": defineMethod(
		z.object({ root: RootRef, base: z.string(), author: GitAuthor, auth: GitAuth.optional(), keep: z.boolean().optional() }),
		z.object({
			result: z.enum(["merged", "up_to_date", "conflict"]),
			head: z.string().nullable(),
			files: z.array(z.string()),
			/** Drizzle migrations of the branch that clashed with the base's numbers and were moved up after them. */
			renumbered: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
		}),
	),
	/** What merging the base would conflict on, without touching the tree. */
	"git.conflictPreview": defineMethod(z.object({ root: RootRef, base: z.string() }), z.object({ conflicts: z.boolean(), files: z.array(z.string()) })),
	/** Commits the merge that is half done, its conflicts resolved by hand. Refused with `unresolved_conflicts` while a conflict marker is left. */
	"git.finishMerge": defineMethod(z.object({ root: RootRef, author: GitAuthor }), z.object({ sha: z.string() })),
	/** Aborts the merge, rebase, cherry-pick or revert that is half done. */
	"git.abort": defineMethod(z.object({ root: RootRef }), z.object({ aborted: GitOperation })),

	/** Full state of a canvas document, creating it from the files on disk when it has never been opened. */
	"doc.load": defineMethod(DocRef, z.object({ state: z.string(), /** Built from files just now: the runner had no saved document state. */ fresh: z.boolean() })),
	/** Applies a Yjs update (base64) from the API's replica. `author` is who made the edit, for autosave commits. */
	"doc.apply": defineMethod(DocRef.extend({ update: z.string(), author: GitAuthor.optional() }), OkResult),
	/** Replaces the runner's document with the API's live replica (used when the runner lost its saved state while people were editing). */
	"doc.adopt": defineMethod(DocRef.extend({ state: z.string() }), OkResult),
	/** Writes pending document changes to files and commits them. */
	"history.save": defineMethod(DocRef.extend({ message: z.string().optional(), author: GitAuthor }), z.object({ sha: z.string().nullable() })),
	/** Restores the canvas to a past commit as one new commit and reloads the document from the files. */
	"history.restore": defineMethod(DocRef.extend({ sha: z.string(), author: GitAuthor }), z.object({ sha: z.string() })),
	/** Pushes a canvas history to a branch of another git remote (the organization's "workspace history remote"). */
	"history.push": defineMethod(DocRef.extend({ url: z.string().max(500), branch: z.string().max(200), auth: GitAuth.optional() }), OkResult),
	"history.status": defineMethod(DocRef, z.object({ head: z.string().nullable(), dirty: z.array(z.string()) })),
	/**
	 * Moves a board from tabs to docs, once (`settings.docsVersion`): each tab (`tabs`, in order, the first being the
	 * board's own document named by the ref) becomes a doc of the board. Answers how many docs were made (0: done before).
	 */
	"doc.migrateDocs": defineMethod(DocRef.extend({ tabs: z.array(z.object({ sheet: SheetRef.nullable(), title: z.string().max(200) })).max(200) }), z.object({ made: z.number().int() })),
	/** A sheet was deleted: its document is closed and its directory moved under `.yard/archive/sheets/`, then committed (it stays in git history). */
	"doc.archive": defineMethod(z.object({ workspaceId: z.string(), sheet: SheetRef, author: GitAuthor }), OkResult),

	/** Refills a freshly provisioned home from the org bucket (after moving the workspace to this runner). */
	"workspace.restore": defineMethod(z.object({ workspaceId: z.string() }), z.object({ files: z.number().int() })),
	/** `moved`: the workspace now lives on another runner, which backs it up from there; this one only lets go. */
	"workspace.archive": defineMethod(z.object({ workspaceId: z.string(), moved: z.boolean().optional() }), OkResult),
	"workspace.remove": defineMethod(z.object({ workspaceId: z.string() }), OkResult),
	/**
	 * `frozen`: the workspace is about to be copied to another runner. Agents, shells and boxes stop, the canvas is
	 * written to disk, and every call that could change its files is refused until it is thawed (`frozen: false`).
	 */
	"workspace.freeze": defineMethod(z.object({ workspaceId: z.string(), frozen: z.boolean() }), OkResult),
	/**
	 * What a move copies, summed up: every file's path and content hash, symlinks and directories, in one digest. Two
	 * runners holding the same home give the same digest. `list`: also the entries, to name what differs.
	 */
	"workspace.manifest": defineMethod(
		z.object({ workspaceId: z.string(), list: z.boolean().optional() }),
		z.object({ files: z.number().int(), dirs: z.number().int(), symlinks: z.number().int(), bytes: z.number(), digest: z.string(), entries: z.array(z.string()).optional() }),
	),

	/** Clones a repository under `~/repos/<slug>`, or fetches it when it is already there. */
	/**
	 * Runs a repository's test commands and reads their output (`packages/shared/src/tests`). With `checkout`, in a
	 * scratch detached worktree of the workspace's clone (`root` is the `repo` root) at that sha, in the workspace's
	 * test box, optionally with a project branch merged in (`git merge --no-commit`); without, in the project's
	 * worktree (`root` is the `worktree` root) in the project's box. Since 0.18.0.
	 */
	"tests.run": defineMethod(
		z.object({
			root: RootRef,
			/** Who started the run (local control). */
			requestedBy: RequestedBy.optional(),
			setup: z.string().max(2000).nullable().optional(),
			commands: z
				.array(
					z.object({
						name: z.string(),
						run: z.string().max(2000),
						/** `progress` since 0.38.0. */
						format: z.enum(RUN_FORMATS),
						timeoutMin: z.number().int().min(1).max(120),
						/** Where in the checkout it runs, relative to its root (0.38.0); the root without. */
						dir: TestRunDir.optional(),
					}),
				)
				.min(1)
				.max(10),
			checkout: z.object({ sha: z.string().regex(/^[0-9a-f]{7,64}$/), mergeBranch: z.string().optional() }).optional(),
			/** With `checkout`: what its runs report as (`TestRun.origin`); `base` for `yard tests base`, `baseline` without. */
			origin: z.enum(["baseline", "base"]).optional(),
		}),
		TestsRunResult,
	),
	"repo.ensure": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), url: z.string(), auth: GitAuth.optional(), /** Stay on this branch instead of the remote's default. */ branch: z.string().optional() }),
		/** `warning`: the clone is usable but incomplete, e.g. its Git LFS files were not downloaded. Since 0.51.0. */
		z.object({ defaultBranch: z.string(), head: z.string().nullable(), warning: z.string().max(400).nullable().optional() }),
	),
	/** Remote branches of a primary clone, and the one it is checked out at. */
	"repo.branches": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), /** To ask the remote what it has now; without it the answer is from the last fetch. */ auth: GitAuth.optional() }),
		/** `details`: each branch's last commit, newest first (older runners leave it out). */
		z.object({ branches: z.array(z.string()), current: z.string(), details: z.array(z.object({ name: z.string(), commit: z.string(), date: z.string(), subject: z.string() })).optional() }),
	),
	/** Fetches and puts a primary clone on another branch of its remote. */
	"repo.checkout": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), branch: z.string(), auth: GitAuth.optional() }), z.object({ head: z.string().nullable() })),
	/**
	 * The blob ids of files at the head of a primary clone (the workspace's copy, on its branch), for monitors' linked
	 * files: `blob` is null for a path that is not a file there (deleted or moved). `commit` is the last commit that
	 * touched the path, looked up only when `known` was sent and differs from `blob`. Runners from 0.23.0.
	 */
	"repo.blobs": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), paths: z.array(z.object({ path: z.string().min(1).max(500), known: z.string().max(64).nullable().optional() })).max(500) }),
		z.object({
			head: z.string().nullable(),
			files: z.array(z.object({ path: z.string(), blob: z.string().nullable(), commit: z.object({ sha: z.string(), author: z.string(), at: z.string() }).nullable() })),
		}),
	),
	"repo.remove": defineMethod(z.object({ workspaceId: z.string(), slug: z.string() }), OkResult),
	/** What a web page says about itself (title, description, image), fetched inside the workspace's box. */
	"link.preview": defineMethod(
		z.object({ workspaceId: z.string(), url: z.string().max(2000) }),
		z.object({
			url: z.string(),
			title: z.string().nullable(),
			description: z.string().nullable(),
			image: z.string().nullable(),
			site: z.string().nullable(),
			/** The page's headers let other sites show it in a frame. Missing from older runners. */
			frameable: z.boolean().optional(),
		}),
	),

	/**
	 * A mod's `http` step (plan 04), from this computer. `⟦yard-secret:NAME⟧` tokens in the URL, headers, body and auth
	 * are filled with the opened values just before the call; every hop (redirects too) must be a host in `allow`, or
	 * the call is refused with `blocked_host`. The answer comes back with each secret value masked. Since 0.58.0.
	 */
	"mods.http": defineMethod(
		z.object({
			workspaceId: z.string(),
			modId: z.string(),
			request: z.object({
				method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
				url: z.string().max(4000),
				headers: z.record(z.string(), z.string().max(8000)),
				body: z.string().max(1_000_000).nullable(),
				/** Built into `Authorization` here, after the secrets are in (a Basic header is encoded from them). */
				auth: z.union([z.object({ basic: z.object({ user: z.string().max(500), password: z.string().max(500) }) }), z.object({ bearer: z.string().max(500) })]).nullable(),
			}),
			/** Secret values sealed to the org vault: opened here, never written down. */
			sealedSecrets: z.record(z.string(), SealedValue),
			/** Values of secrets kept before the vault was sealed (still per call, never on disk). */
			plainSecrets: z.record(z.string(), z.string()),
			allow: z.array(z.string().max(300)).max(100),
			allowPrivate: z.boolean(),
			timeoutMs: z.number().int().min(1000).max(60_000),
			maxBytes: z.number().int().min(1).max(5_000_000),
		}),
		z.object({ status: z.number().int(), headers: z.record(z.string(), z.string()), body: z.string(), truncated: z.boolean(), ms: z.number().int() }),
	),
	/**
	 * Runs a flow (or one step of it, `only`) inside the workspace's box with `yard-check` (docs/monitors.md). The
	 * environment's values, secrets included, travel in these params only: never written to a file, and masked in
	 * the result and in logs. `allowPrivate` is false on official runners: private and metadata addresses are
	 * blocked. Emits `monitor.step` per finished step.
	 */
	"monitor.run": defineMethod(
		z.object({
			workspaceId: z.string(),
			runId: z.string(),
			steps: z.array(FlowStep).max(50),
			/** Index of the one step to test; earlier steps run first when `withPrevious`. */
			only: z.number().int().min(0).max(50).optional(),
			withPrevious: z.boolean().optional(),
			env: z.record(z.string(), z.string()),
			/**
			 * Secret values sealed to the org vault (decision 22): the runner opens them and adds them to `env`. Only sent
			 * to runners that report `capabilities.vault`.
			 */
			sealedEnv: z.record(z.string(), SealedValue).optional(),
			/** Names in `env` (or `sealedEnv`) whose values are secret. */
			secretNames: z.array(z.string()).max(500),
			allowPrivate: z.boolean(),
			/** A URL the box can reach when the network works (the API's health URL): failures are blamed on the runner when it cannot. */
			probeUrl: z.string().max(2000).optional(),
			timeoutMs: z.number().int().min(1000).max(15 * 60_000),
		}),
		FlowRunResult,
	),
	/**
	 * Talks to an insight source (a Postgres database) from inside the workspace's box: `introspect` lists its tables
	 * and columns, `query` runs one validated SELECT in a READ ONLY transaction with a statement timeout, then rolls
	 * back. The connection URL travels in these params only.
	 */
	"insight.query": defineMethod(
		z.object({
			workspaceId: z.string(),
			mode: z.enum(["introspect", "query"]),
			/** A runner older than the vault gets the URL itself; one with `capabilities.vault` gets `sealedUrl`. */
			url: z.string().max(2000).optional(),
			/** The connection URL sealed to the org vault (decision 22); the runner opens it. */
			sealedUrl: SealedValue.optional(),
			/**
			 * What the URL was said to point at when it was stored (`host`, `port`, `database`, shown in the app): the runner
			 * refuses a sealed URL that points elsewhere, so the label people see cannot lie about where queries go.
			 */
			display: z.object({ host: z.string().max(500), port: z.number().int().nullable(), database: z.string().max(500) }).optional(),
			sslMode: InsightSslMode,
			allowSelfSigned: z.boolean(),
			allowPrivate: z.boolean(),
			sql: z.string().max(20_000).optional(),
			maxRows: z.number().int().min(1).max(10_000).default(10_000),
			timeoutMs: z.number().int().min(1000).max(60_000).default(60_000),
		}),
		z.object({
			result: InsightResult.optional(),
			tables: z
				.array(z.object({ schema: z.string(), name: z.string(), columns: z.array(z.object({ name: z.string(), type: z.string(), nullable: z.boolean() })) }))
				.optional(),
		}),
	),

	/** Creates a container: its directory, history repo, worktrees and box. */
	"container.create": defineMethod(
		z.object({
			workspaceId: z.string(),
			slug: z.string(),
			gpu: z.boolean().optional(),
			kvm: z.boolean().optional(),
			/**
			 * Repositories to check out: a writable worktree on `branch`, or a read-only checkout of the default branch.
			 * `auth` (0.55.0+): the repository's credentials, for its Git LFS files, which are downloaded after the checkout.
			 */
			repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string(), auth: GitAuth.optional() })),
			/** Ids of workspace blocks to copy into the container's canvas. */
			blockIds: z.array(z.string()),
			/** Paths (relative to the workspace home) of attachment files to copy into the container. */
			attachments: z.array(z.string()).default([]),
			/** The sheet `blockIds` are on; null or absent: the workspace canvas (its first sheet). */
			sheet: SheetRef.nullable().optional(),
			/** Documents the creator may open: mirrors among the blocks are seeded from their source only when it is one of these. */
			sources: z.array(z.string().max(120)).max(200).optional(),
			/** What `spec.md` starts with (a project made from a spec block). Pictures it names (`uploads/…`) are copied in from the workspace. */
			spec: z.string().max(400_000).optional(),
			/** Since 0.39.0: the context plan, applied in place of `blockIds`, `sheet` and `sources` (which older runners read). */
			plan: ProjectPlan.optional(),
		}),
		/** `warnings` (0.55.0+): repositories set up without all of their Git LFS files, and why. */
		z.object({ path: z.string(), warnings: z.array(z.object({ repo: z.string(), text: z.string().max(600) })).optional() }),
	),
	/** Since 0.39.0: brings what a context plan holds into a project (linking later is the same as at creation), and adds it to `.yard/context.json`. */
	"container.applyPlan": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), plan: ProjectPlan }), z.object({ copied: z.number().int(), files: z.number().int() })),
	/** Stops the box, removes worktrees and moves the container directory to trash. */
	"container.remove": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	/**
	 * Removes a finished container's worktree checkouts and keeps the container
	 * itself (spec, canvas, chat). `restoreWorktrees` checks them out again when
	 * the container is worked on once more.
	 */
	/**
	 * Closing puts a container away: worktrees and box go, its directory moves to
	 * `~/.archived/<slug>` with everything else in it. Reopening brings it back.
	 */
	"container.close": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	"container.reopen": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Copies (or moves) a file or directory between two roots of one workspace. `toPath` is where it lands; an existing name gets a suffix. */
	"fs.transfer": defineMethod(
		z.object({ from: RootRef, fromPath: z.string(), to: RootRef, toDir: z.string(), move: z.boolean(), actor: ConflictActor.optional() }),
		z.object({ path: z.string(), files: z.number().int(), ...Reconciled }),
	),
	"container.dropWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	"container.restoreWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Checks repositories out in a container that exists: new worktrees or read-only checkouts, or a read-only one put on its branch. */
	"container.attachRepos": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		z.object({ repos: z.array(z.object({ slug: z.string(), branch: z.string().nullable() })) }),
	),
	/**
	 * A project's direct checkout of `repo` becomes a worktree on `branch` (`ctr/<slug>`) with the commits it made; the
	 * clone goes back to the workspace branch (`base`, `origin/<branch>`) and is let go. `checkout_dirty` while the
	 * clone has uncommitted changes.
	 */
	"container.switchToWorktree": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repo: z.string(), branch: z.string(), base: z.string() }),
		z.object({ branch: z.string().nullable(), warning: z.string().nullable() }),
	),
	/**
	 * The checkouts git knows of inside a container's directory, made by Yard or not (an agent's own
	 * `git worktree add`). One of a repository Yard keeps elsewhere is moved to `<slug>/<repo>` when that is free.
	 * `dir` is the checkout's path inside the container's directory: deeper ones (`atlas/wt-fix`) are answered too,
	 * for the API to list as unmanaged.
	 */
	"container.worktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string() }),
		z.object({ worktrees: z.array(z.object({ repo: z.string(), dir: z.string(), branch: z.string().nullable() })) }),
	),
	/**
	 * Removes a checkout made in a container without Yard (`git worktree add`), `path` being its path inside the
	 * container's directory as `container.worktrees` answers it; never the container's own `<slug>/<repo>`. Its branch
	 * is kept. With `dryRun` nothing changes: `ahead` counts the commits on its branch that `base` (the project's
	 * branch) has not, null when either is unknown, and `dirty` says it has uncommitted files, which removing it loses.
	 * `worktree_not_found` when git lists no such checkout.
	 */
	"container.removeWorktree": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repo: z.string(), path: z.string().max(500), base: z.string().nullable(), dryRun: z.boolean() }),
		z.object({ removed: z.boolean(), branch: z.string().nullable(), ahead: z.number().int().nullable(), dirty: z.boolean() }),
	),
	/**
	 * Renames a container worktree's branch (`git branch -m`), for the name an AI suggested. Refused once the branch has
	 * an upstream (it was pushed) or when `to` exists: answers `renamed: false` then, and nothing changes.
	 */
	"container.renameBranch": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repo: z.string(), from: z.string(), to: z.string() }),
		z.object({ renamed: z.boolean(), reason: z.string().optional() }),
	),
	/**
	 * A tarball of a worktree's current state, uncommitted and untracked (not ignored) files included (docs/hosting.md,
	 * Source and builds): uploaded with a signed PUT for another runner, or (`url` null, protocol 3) written straight
	 * into this runner's own hosting directory when the app runs here, with no bucket. `sha` is the git tree of that
	 * state: the same files give the same sha, so a rebuild can be skipped. Since runner 0.10.0. `slug` null (since
	 * 0.24.0): the workspace's own copy of the repository, on its base branch, for an app of the workspace itself.
	 * `branch` (with `slug` null, since 0.50.0): the tree of `origin/<branch>` in that copy as it was last fetched, for an
	 * environment (docs/hosting.md, Environments); its working copy is never touched. `branch_not_found` when there is none.
	 */
	"container.sourceArchive": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string().nullable(), repo: z.string(), url: z.string().nullable(), maxBytes: z.number().int().positive().default(512 * 1024 * 1024), branch: z.string().max(250).optional() }),
		z.object({ sha: z.string(), size: z.number() }),
	),
	/** Which of these paths exist in a worktree (`slug` null, since 0.24.0: in the workspace's own copy): an app whose `workdir` or `Dockerfile` is missing is not on this branch. */
	/**
	 * Attachments with an origin, measured and copied. `apply`: `none` only measures; `clean` copies when the origin
	 * changed and the copy has no edits (Live, at turn start); `force` copies whatever the copy holds (Update, discard).
	 */
	"container.syncAttachments": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), items: z.array(z.object({ id: z.string(), path: z.string().max(1000), origin: z.string().max(1000), version: z.string().nullable(), apply: z.enum(["none", "clean", "force"]) })).max(50) }),
		z.object({ items: z.array(z.object({ id: z.string(), originVersion: z.string().nullable(), changed: z.boolean(), localEdits: z.boolean(), originMissing: z.boolean(), copied: z.boolean() })) }),
	),
	/** `branch` (with `slug` null, since 0.50.0): the paths are looked up in `origin/<branch>` of the workspace's copy; every one is missing when the branch is. */
	"container.pathsExist": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string().nullable(), repo: z.string(), paths: z.array(z.string().max(300)).max(200), branch: z.string().max(250).optional() }),
		z.object({ missing: z.array(z.string()) }),
	),
	/** Copies workspace blocks into a container's canvas (linking) or container blocks back to the workspace (sync back). */
	"container.copyBlocks": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), direction: z.enum(["link", "syncBack"]), blockIds: z.array(z.string()), actor: ConflictActor.optional(), /** Linking from a sheet other than the first. */ sheet: SheetRef.nullable().optional() }),
		z.object({ copied: z.number().int(), ...Reconciled }),
	),

	/** Conflicts of a workspace that are still open, from the runner's own records. */
	"conflict.list": defineMethod(z.object({ workspaceId: z.string() }), z.object({ conflicts: z.array(ConflictRecord) })),
	/** A text conflict's three versions (`base` is null when it is not known), and the merge an agent proposed, if one did. */
	"conflict.read": defineMethod(
		z.object({ workspaceId: z.string(), id: z.string() }),
		z.object({ conflict: ConflictRecord, base: z.string().nullable(), ours: z.string().nullable(), theirs: z.string().nullable(), proposal: z.string().nullable().optional() }),
	),
	/** One version of a conflict as bytes (base64), for pictures and other files. */
	"conflict.blob": defineMethod(z.object({ workspaceId: z.string(), id: z.string(), side: z.enum(["base", "ours", "theirs"]) }), z.object({ content: z.string(), size: z.number() })),
	/** Settles a conflict: writes the result, commits it to the history and forgets the kept versions. */
	"conflict.resolve": defineMethod(
		z.object({ workspaceId: z.string(), id: z.string(), resolution: ConflictResolution, author: GitAuthor }),
		z.object({ path: z.string(), keptAs: z.string().nullable(), sha: z.string().nullable() }),
	),
	/**
	 * Takes a screenshot inside a box: of a URL (headless Chromium), or of the
	 * box's virtual display. The PNG is written under `uploads/` of the
	 * workspace or container.
	 */
	/**
	 * The TCP ports something in a workspace's or project's box listens on (docs/previews.md), read inside the box.
	 * Empty when the box is not running; it is never started for this.
	 */
	"preview.ports": defineMethod(BoxRef, z.object({ running: z.boolean(), ports: z.array(BoxPort) })),
	"screen.capture": defineMethod(
		z.object({
			workspaceId: z.string(),
			container: z.string().optional(),
			mode: z.enum(["url", "screen"]),
			url: z.string().max(2000).optional(),
			width: z.number().int().min(200).max(3840).default(1440),
			height: z.number().int().min(200).max(2160).default(900),
			fullPage: z.boolean().default(false),
		}),
		z.object({
			/** Relative to the workspace or container directory. */
			path: z.string(),
			width: z.number().int(),
			height: z.number().int(),
			/** Problems noticed while capturing: a blank page, horizontal overflow, console errors. */
			warnings: z.array(z.string()),
		}),
	),
	/**
	 * Records a video inside a box (W13): a URL as it loads and runs (headless Chromium), or the box's virtual display,
	 * for `seconds`. The WebM is written where `screen.capture` writes pictures (a project's `.yard/screenshots/`, the
	 * workspace's `uploads/`), so the Outputs tab shows it.
	 */
	"screen.record": defineMethod(
		z.object({
			workspaceId: z.string(),
			container: z.string().optional(),
			mode: z.enum(["url", "screen"]),
			url: z.string().max(2000).optional(),
			width: z.number().int().min(200).max(3840).default(1280),
			height: z.number().int().min(200).max(2160).default(720),
			seconds: z.number().int().min(1).max(120).default(10),
		}),
		z.object({
			/** Relative to the workspace or container directory. */
			path: z.string(),
			width: z.number().int(),
			height: z.number().int(),
			seconds: z.number().int(),
			warnings: z.array(z.string()),
		}),
	),
	/** Per-worktree branch state for a container. */
	"container.status": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), base: z.string() })) }),
		z.object({
			repos: z.array(
				z.object({
					slug: z.string(),
					branch: z.string().nullable(),
					additions: z.number().int(),
					deletions: z.number().int(),
					dirty: z.number().int(),
					commits: z.number().int(),
					pushed: z.boolean(),
					unpushed: z.number().int(),
					// Since the git actions per worktree; a runner from before sends none of these.
					aheadBase: z.number().int().default(0),
					behindBase: z.number().int().default(0),
					upstreamBehind: z.number().int().default(0),
					operation: GitOperation.nullable().default(null),
					head: z.string().nullable().default(null),
					conflicted: z.array(z.string()).default([]),
				}),
			),
			/** The agent's `.yard/progress.md`, parsed; null without one. A runner from before sends nothing: keep what is stored. */
			progress: ProjectProgress.nullable().optional(),
			/** The agent's `.yard/report.md` (`readReport`); null without one. A runner from before sends nothing: keep what is stored. */
			report: z.string().nullable().optional(),
		}),
	),

	"storage.pull": defineMethod(z.object({ root: RootRef, path: z.string(), url: z.string() }), z.object({ size: z.number() })),
	"sync.now": defineMethod(z.object({ workspaceId: z.string() }), z.object({ uploaded: z.number().int(), bytes: z.number() })),
} as const;

export type RunnerMethod = keyof typeof runnerMethods;

/**
 * GitHub access for a process in a box (an agent turn, a terminal's shell): the token of the person it acts for, or
 * the installation's for reading. It lives in that process's environment and nowhere else.
 */
export const BoxGithub = z.object({ token: z.string().min(8).max(4096), host: z.string().max(255).optional() });

/** Streams the API opens on a runner. Params are validated; chunks are free-form per stream. */
export const AgentTurnParams = z.object({
	workspaceId: z.string(),
	/** Who started the turn (local control: at `ask`, a turn of someone other than the owner waits for them). */
	requestedBy: RequestedBy.optional(),
	/** Container slug; omit for the workspace agent. */
	container: z.string().optional(),
	turnId: z.string(),
	provider: AgentProvider,
	/**
	 * A mod's agent (`provider` is `mod:<mod>.<name>`): the mod's files, written into the box for the turn, and the
	 * command among them that speaks ACP (run through `yard-acp`). Its key, from the secret `keyEnv` names, comes in
	 * `apiKey` / `sealedApiKey` like any other. A runner from before refuses the turn's params, so it never runs.
	 */
	modAgent: z
		.object({
			mod: z.string().max(40),
			command: z.array(z.string().max(500)).min(1).max(20),
			keyEnv: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/).optional(),
			/** Variables from the mod's setup answers, as `env` in its `mod.json` names them. */
			env: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/), z.string().max(2000)).optional(),
			files: z.record(z.string().max(200), z.string().max(256_000)),
		})
		.optional(),
	model: z.string().optional(),
	effort: z.string().optional(),
	prompt: z.string(),
	/** The CLI's session id from the previous turn of this chat. */
	resume: z.string().max(200).optional(),
	/**
	 * The chat the turn belongs to: the CLI's transcripts are kept in a folder of its own in the box home
	 * (`~/.yard/agent-sessions/<chatId>/`), so a later turn (or a terminal) can resume the session. Without it the
	 * transcripts go with the turn's credentials.
	 */
	chatId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
	/** The acting person's agent credentials (base64 tar.gz), placed in the box for this turn only. */
	credentials: z.string().optional(),
	/** Instead of `credentials`: the acting person's API key for this provider, handed to the CLI through its environment for this turn only. */
	apiKey: z.string().optional(),
	/** `credentials` sealed to the org vault (decision 22): the runner opens them just before the turn. */
	sealedCredentials: SealedValue.optional(),
	/** `apiKey` sealed to the org vault. */
	sealedApiKey: SealedValue.optional(),
	/** With `sealedCredentials`: the vaults refreshed tokens are sealed for before they go back (`agent.credentials`). */
	sealTo: z.array(SealTarget).max(50).optional(),
	/** The agent account `credentials` belong to: tokens the CLI refreshes go back to it (`agent.credentials`), even if this stream is gone by then. */
	accountId: z.string().optional(),
	/** Who the agent's commits are attributed to. */
	author: GitAuthor.optional(),
	/** A box session for the `yard` command in the box (`box-cli.ts`): this turn's person, workspace and project. */
	boxSession: z.string().max(2048).optional(),
	/**
	 * The person the turn acts for (their Yard user id): it runs as their own uid in the box, so nobody else's process
	 * there can read its credentials, key or box session. Left out (an older API): the workspace user.
	 */
	member: MemberId.optional(),
	/** How many turns this runner runs at once, when the API holds a setting for it; omitted, the runner keeps its own. */
	concurrency: z.number().int().min(1).max(64).optional(),
	/** The load gate's settings saved for this runner, so a runner that restarted has them again; omitted, it keeps its own. */
	loadPolicy: LoadPolicy.optional(),
	/** What kind of turn this is: chat turns go ahead of project spec and implement turns in the runner's queue. */
	mode: z.enum(["chat", "spec-draft", "implement"]).optional(),
	/** A GitHub token for `git` and `gh` in this turn's process: its environment only, never a file. */
	github: BoxGithub.optional(),
	/** False: the CLI runs with no tools at all (a one-shot question such as naming a project). */
	tools: z.boolean().optional(),
	/** A new stream for the running turn `turnId` after the link dropped: what it emitted meanwhile is repeated. The runner ends the stream with error `turn_gone` when it no longer has the turn. */
	reattach: z.boolean().optional(),
	/** A turn this one carries on from: the runner stops it first if it is still running unobserved. */
	supersedes: z.string().optional(),
	/**
	 * Turns whose background work must survive this turn's start: the work this chat collects, and what other chats
	 * of the same project still track. Every other tagged process in the box whose turn is not running here is a
	 * leftover of an earlier session and is stopped before the agent starts.
	 */
	keepBackground: z.array(z.string()).max(200).optional(),
	/** Read the models the CLI offers this account after the turn and report them (`models` event): the API has none, or old ones. */
	discoverModels: z.boolean().optional(),
	/**
	 * A remote agent session (plan 20): the turn runs on this computer for a workspace that lives on another one. It
	 * runs in the box of the account that belongs to no workspace (as remote runs do), in `sessions/<id>` of its home:
	 * made on the first turn, with each packed repository unpacked there as a git repository of its own, and kept
	 * afterwards for review. `workspaceId` and `container` then only name where the turn belongs. Runners from 0.62.0.
	 */
	session: RemoteSessionParams.optional(),
});
export type AgentTurnParams = z.infer<typeof AgentTurnParams>;

/**
 * An agent's interactive CLI on a terminal (`agent.terminal`): a turn's parameters without a prompt, `chatId` and
 * `credentials` (or `apiKey`) required in practice, and the terminal it is registered as, at its first size.
 */
export const AgentTerminalParams = AgentTurnParams.omit({ prompt: true, tools: true, discoverModels: true, supersedes: true }).extend({
	/** `agent-…`: `pty.open` only ever attaches to such a terminal, never starts a shell for it. */
	terminalId: z.string().regex(/^agent-[A-Za-z0-9_-]{1,64}$/),
	cols: z.number().int().min(1).max(1000),
	rows: z.number().int().min(1).max(1000),
});
export type AgentTerminalParams = z.infer<typeof AgentTerminalParams>;

/**
 * A file read or written as a stream (`fs.readStream`, `fs.writeStream`): `FILE_CHUNK_BYTES` raw bytes per `data`
 * chunk (base64), never one frame for the whole file, which the link cannot carry (`LINK_MAX_FRAME_BYTES`). The
 * sender keeps at most `FILE_STREAM_WINDOW` data chunks unacknowledged, so neither end buffers the file and pings
 * still get through.
 */
export const FILE_CHUNK_BYTES = 1024 * 1024;
export const FILE_STREAM_WINDOW = 8;
/** The largest file either stream moves: what the direct file route has always allowed. */
export const FILE_STREAM_MAX_BYTES = 512 * 1024 * 1024;


/** Chunks a file stream's sender writes. `head` comes first from `fs.readStream`; `end` follows the last `data`. */
export const FileStreamOut = z.discriminatedUnion("type", [
	z.object({ type: z.literal("head"), size: z.number().int().min(0), mtime: z.string() }),
	z.object({ type: z.literal("data"), data: z.string() }),
	z.object({ type: z.literal("end"), bytes: z.number().int().min(0) }),
	z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export type FileStreamOut = z.infer<typeof FileStreamOut>;
/** What a file stream's receiver answers: how many data chunks it has taken. */
export const FileStreamAck = z.object({ type: z.literal("ack"), n: z.number().int().min(0) });

export const runnerStreams = {
	...syncStreams,
	...runMoveStreams,
	/**
	 * Reads a file in chunks, for files too large for one `fs.read` frame (downloads). Opening fails with `not_found`,
	 * `not_a_file`, `invalid_path`, or `too_large` above `maxBytes`. Chunks out (`FileStreamOut`): `head`, then `data`
	 * up to `head.size` bytes, then `end`, or `error` when the file could not be read to the end (it shrank). Chunks in
	 * are `ack`s; the runner stops reading when the API ends the stream. Since 0.57.0.
	 */
	"fs.readStream": z.object({ root: RootRef, path: z.string(), maxBytes: z.number().int().positive().max(FILE_STREAM_MAX_BYTES).default(FILE_STREAM_MAX_BYTES) }),
	/**
	 * Writes a file sent in chunks (relayed uploads), atomically: nothing is at `path` until every byte arrived. Chunks
	 * in (`FileStreamOut`): `data`, then `end` with the byte count. Chunks out: an `ack` per data chunk written, then
	 * `end` once the file is in place (`bytes`: its size), or `error` (`too_large` past `size`, `incomplete` when `end`
	 * counts other bytes). Ended by the API before `end`, nothing is written. Since 0.57.0.
	 */
	"fs.writeStream": z.object({ root: RootRef, path: z.string(), size: z.number().int().min(0).max(FILE_STREAM_MAX_BYTES) }),
	/**
	 * Runs one agent turn inside the workspace's or container's box. Chunks out are `AgentEvent`s. The turn outlives a
	 * dropped link for a while: `reattach` attaches a new stream to it (what it emitted meanwhile is repeated).
	 */
	"agent.turn": AgentTurnParams,
	/**
	 * Starts an agent's own interactive CLI (`claude`, `codex`) on a PTY in the box, resuming the chat's CLI session,
	 * with a turn's credentials, environment and slot. Its bytes do not go over this stream: the PTY is registered as
	 * `terminalId`, so `pty.open` attaches to it like to any terminal. Chunks out are `AgentEvent`s: `started`, what
	 * its transcript records (`terminal_input`, the reply, tools, `turn_end`, `session`), `credentials`, then one
	 * `done` when the CLI exited. Chunks in are `AgentTerminalInput`. It outlives a dropped link like a turn
	 * (`reattach`).
	 */
	"agent.terminal": AgentTerminalParams,
	/**
	 * Signs an agent CLI in, inside a throwaway sandbox. Chunks out are `AgentLoginEvent`s. The attempt outlives a
	 * dropped link for a while: `resume` attaches a new stream to the attempt `loginId` (what it said so far is
	 * repeated), and fails with an `error` event when the runner no longer has it.
	 */
	"agent.login": z.object({
		loginId: z.string(),
		provider: z.enum(["claude", "codex", "cursor", "grok", "fake"]),
		resume: z.boolean().optional(),
		/** Who is signing an agent in (local control: the owner is asked first at `approved` and `ask`). */
		requestedBy: RequestedBy.optional(),
		/** The vaults the sign-in is sealed for before it leaves the runner (decision 22): `authorized` then carries `sealed`, not `bundle`. */
		sealTo: z.array(SealTarget).max(50).optional(),
	}),
	/**
	 * One HTTP exchange or WebSocket with a port in a box, for a private preview (docs/previews.md). Chunks both ways
	 * are edge-tunnel frames (`protocol/tunnel.ts`) of stream 1: the API sends `open` and the request body, the runner
	 * answers `response` and the body (or `ws.open` and messages), with `window` for flow control. The runner reaches
	 * the port from inside the box, so a server bound to 127.0.0.1 there opens too.
	 */
	"preview.open": BoxRef.extend({ port: z.number().int().min(1).max(65535) }),
	"pty.open": z.object({
		workspaceId: z.string(),
		container: z.string().optional(),
		terminalId: z.string(),
		cols: z.number().int(),
		rows: z.number().int(),
		/** What the prompt shows instead of the POSIX account and the container id: `alex@asset-library`. */
		user: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).optional(),
		host: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
		/** A box session for the `yard` command in this shell: the person who opened the terminal. */
		boxSession: z.string().max(2048).optional(),
		/** The person who opened the terminal: a new shell runs as their own uid in the box. Left out: the workspace user. */
		member: MemberId.optional(),
		/** A GitHub token for `git` and `gh` in this shell, as of when it starts. */
		github: BoxGithub.optional(),
		/** A new shell starts in this folder under the box's working folder (changed into inside the box). */
		cwd: TerminalCwd.optional(),
		/** Someone other than the opener watching: attach to a running shell only, never start one, and send no input. */
		watch: z.boolean().optional(),
		/** A shell inside this hosted app's container (`docker exec`) instead of in a box. */
		appInstanceId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
		/** Who opened it (local control: a terminal of someone other than the machine's owner waits for their approval). */
		requestedBy: RequestedBy.optional(),
	}),
	/**
	 * Moving a workspace between runners without a bucket. `export` packs the
	 * home into a gzip'd tar: chunks out are `{ type: "data", data }` (base64),
	 * then `{ type: "end", bytes }` or `{ type: "error", message }`; chunks in
	 * are `{ type: "ack", n }`. `import` is the other end: it takes the data
	 * chunks and `{ type: "end" }`, and answers `ack`, then `done` or `error`.
	 */
	"workspace.export": z.object({ workspaceId: z.string() }),
	"workspace.import": z.object({ workspaceId: z.string() }),
} as const;

export type RunnerStream = keyof typeof runnerStreams;

export const PtyClientChunk = z.discriminatedUnion("type", [
	z.object({ type: z.literal("input"), data: z.string() }),
	z.object({ type: z.literal("resize"), cols: z.number().int(), rows: z.number().int() }),
]);
export const PtyServerChunk = z.discriminatedUnion("type", [
	/** Base64 so multi-byte sequences split across reads survive transport. */
	z.object({ type: z.literal("output"), data: z.string() }),
	z.object({ type: z.literal("system"), message: z.string() }),
]);
export type PtyClientChunk = z.infer<typeof PtyClientChunk>;
export type PtyServerChunk = z.infer<typeof PtyServerChunk>;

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
