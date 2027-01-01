/**
 * Runner link methods for the machine and its boxes: the runner itself (info, token, concurrency, load, updates), a
 * project home's provisioning, usage, archive and moves, and the processes in a box. Spread into `runnerMethods`.
 */
import { z } from "zod";
import { defineMethod, RunnerCapabilities } from "./link.ts";
import { RequestedBy } from "./control.ts";
import { Empty, OkResult } from "./method-helpers.ts";
import { BoxRef, LoadPolicy, StoppedBy, WorkspaceAccount } from "./runner-refs.ts";

export const boxMethods = {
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
} as const;
