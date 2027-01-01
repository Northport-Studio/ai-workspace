import { z } from "zod";
import { EdgeOrgUsage } from "./public-hosting.ts";
import { OrgRole, WorkspaceOrgAccess, WorkspaceRole } from "../roles.ts";
import { Email } from "./auth.ts";
import { RunnerKind } from "./runner.ts";
import { ControlLevel } from "../protocol/control.ts";

/**
 * How far an agent goes to verify its work, told to it in one sentence: `quick` (fast checks and the tests next to the
 * change), `standard` (also the wider set the repository's guide asks for once, before finishing), `thorough` (also the
 * slow suites that cover the change, even when they take long). Set for a workspace; a project may have its own.
 */
export const VerificationDepth = z.enum(["quick", "standard", "thorough"]).meta({ id: "VerificationDepth" });
export type VerificationDepth = z.infer<typeof VerificationDepth>;

/** How a project checks a repository out: a worktree of its own (`worktree`), or the repository's own checkout in `repos/<repo>` (`direct`). */
export const CheckoutMode = z.enum(["worktree", "direct"]).meta({ id: "CheckoutMode" });
export type CheckoutMode = z.infer<typeof CheckoutMode>;

/** How many days a closed project is kept before it is deleted for good: 1 to 30. */
export const CLOSED_PROJECT_RETENTION_MAX_DAYS = 30;
export const ClosedProjectRetentionDays = z.number().int().min(1).max(CLOSED_PROJECT_RETENTION_MAX_DAYS).meta({ id: "ClosedProjectRetentionDays" });

/** Ceilings for each container of a workspace: CPU cores and memory. Null means no limit. Storage is reported, not capped. */
export const WorkspaceLimits = z
	.object({
		cpus: z.number().min(0.25).max(256).nullable(),
		memoryMb: z.number().int().min(256).max(4_194_304).nullable(),
		/**
		 * How far a check run (`yard run --memory` in a box) may raise its box's memory limit while it runs, when the
		 * runner has room: at least `memoryMb`, and only with a memory limit. Null: off. Left out of an update: unchanged.
		 */
		checkMemoryMb: z.number().int().min(256).max(4_194_304).nullable().optional(),
		/** Size of each container's `/dev/shm` in MB (Chromium and test runners use it). Null: 1 GB, at most half the memory limit. Left out of an update: unchanged. */
		shmMb: z.number().int().min(64).max(16_384).nullable().optional(),
	})
	.meta({ id: "WorkspaceLimits" });
export type WorkspaceLimits = z.infer<typeof WorkspaceLimits>;

export const WorkspaceStatus = z.enum(["provisioning", "ready", "error", "archived"]);
export type WorkspaceStatus = z.infer<typeof WorkspaceStatus>;

export const WorkspaceRunner = z
	.object({
		id: z.string(),
		name: z.string(),
		kind: RunnerKind,
		online: z.boolean(),
		/** How close this workspace is to a limit: its runner's machine, or its own CPU and memory. Null when the runner is offline or connected to another API process. */
		load: z.enum(["normal", "high", "critical"]).nullable(),
		/** When it last connected or went away: while it is offline, since when (ISO time). */
		lastSeenAt: z.string().nullable(),
		gpu: z.boolean(),
		/** Its Docker has the Sysbox runtime: "Docker inside containers" can be turned on. */
		sandboxedDocker: z.boolean(),
		/** Its machine has hardware virtualisation (`/dev/kvm`) Docker can hand over: "Android emulator (KVM)" can be turned on. */
		kvm: z.boolean(),
		personal: z.object({ ownerName: z.string(), othersCanEdit: z.boolean() }).nullable(),
		/** The local control its owner set on the machine (Privacy & control in the desktop app); null for a runner that does not report one. */
		control: z.object({ level: ControlLevel, paused: z.boolean() }).nullable(),
		/** This workspace's setup waits on the machine for the runner's owner to approve it. */
		waitingForOwner: z.boolean(),
	})
	.meta({ id: "WorkspaceRunner" });

/**
 * Getting started: ten steps in three groups, each done from what the workspace holds, however that came about.
 * `hiddenAt`: someone hid the guide. The steps read from the workspace's documents are only as fresh as the documents the API could read
 * (see `quick-start.ts`).
 */
export const QuickStart = z
	.object({
		steps: z.object({
			/** Bring things in: a repository is connected to the workspace. */
			repo: z.boolean(),
			/** A note, picture, file or link is in the workspace's library or on a canvas. */
			context: z.boolean(),
			/** A second person is here, or an invitation is open. */
			invite: z.boolean(),
			/** Ask for something: a project that started work at once. */
			work: z.boolean(),
			/** A project that began with a spec. */
			spec: z.boolean(),
			/** A prototype is in the workspace. */
			prototype: z.boolean(),
			/** An investigation exists. */
			investigate: z.boolean(),
			/** Keep it running: a flow or cron monitor is live. */
			monitor: z.boolean(),
			/** A stat's query was approved. */
			numbers: z.boolean(),
			/** An app is configured for the workspace. */
			app: z.boolean(),
		}),
		done: z.number().int(),
		total: z.number().int(),
		hiddenAt: z.string().nullable(),
	})
	.meta({ id: "QuickStart" });
export type QuickStart = z.infer<typeof QuickStart>;
export const SetQuickStartBody = z.object({ /** True hides the guide, false shows it again. */ hidden: z.boolean() }).meta({ id: "SetQuickStartBody" });

export const Workspace = z
	.object({
		id: z.string(),
		orgId: z.string(),
		slug: z.string(),
		name: z.string(),
		status: WorkspaceStatus,
		/** Why provisioning failed, when `status` is `error`. On a `ready` workspace: why the last move to another runner did not happen. */
		error: z.string().nullable(),
		runner: WorkspaceRunner.nullable(),
		/** The caller's role here, after org role, explicit membership and org-wide access are combined. */
		role: WorkspaceRole,
		orgAccess: WorkspaceOrgAccess,
		defaultAgent: z.string().nullable(),
		defaultModel: z.string().nullable(),
		defaultEffort: z.string().nullable(),
		useGpu: z.boolean(),
		/** "Docker inside containers": `docker` and `docker compose` work in the boxes, through a sandboxed daemon of this workspace's own. Needs a runner with Sysbox (`sandboxedDocker`). */
		useDocker: z.boolean(),
		/** "Android emulator (KVM)": the boxes get the runner's `/dev/kvm`. Needs a runner whose machine has it (`kvm`). */
		useKvm: z.boolean(),
		deleteWorktreesWhenDone: z.boolean(),
		/** "Checkout": what a new project gets for each repository. `direct`: the repository's own checkout in `repos/<repo>`, no worktree. */
		checkoutMode: CheckoutMode,
		/** "Edit only with own GitHub access" for the repositories that do not say (DM37): agents push only for people whose own GitHub account can write. */
		editRequiresOwnAccess: z.boolean(),
		/** Closed projects are deleted for good this many days after they were closed. Null: kept until someone deletes them. */
		closedProjectRetentionDays: ClosedProjectRetentionDays.nullable(),
		/** A project's finished spec is worked on at once, without anyone pressing Work. */
		autoApproveSpec: z.boolean(),
		/** When a project's agent finishes a turn, its worktree branches are pushed as the person whose turn it was. */
		autoPush: z.boolean(),
		/** After that push, pull requests are opened for the branches that have none. Only with `autoPush`. */
		autoOpenPr: z.boolean(),
		/** Pull requests Yard opens say where they come from (the project's link, the agent's summary from the chat, the spec). Off by default: they describe only the change. */
		prProjectContext: z.boolean(),
		/** A chat whose turn was cut off by its runner going offline carries on by itself when the runner is back. */
		autoResume: z.boolean(),
		/** How far its agents go to verify their work; a project may set its own. */
		verificationDepth: VerificationDepth,
		/** The merge queue waits for every CI check of a pull request to pass before it merges it. Off: as soon as GitHub allows it. */
		mergeQueueWaitForChecks: z.boolean(),
		limits: WorkspaceLimits,
		historyRemote: z.string().nullable(),
		/** A small picture (`data:image/…`), or null for the initials. */
		logo: z.string().nullable(),
		/** Where the logo came from: a repository's owner on GitHub, an upload, a file of the workspace. */
		logoSource: z.enum(["github", "upload", "file"]).nullable(),
		/** The repository (`owner/name`) or workspace path it came from. */
		logoRef: z.string().nullable(),
		blockCount: z.number().int(),
		repoCount: z.number().int(),
		containerCount: z.number().int(),
		agentWorking: z.boolean(),
		/** Latest history commit. */
		head: z.string().nullable(),
		lastSyncedAt: z.string().nullable(),
		/**
		 * The organization has a storage bucket this workspace is mirrored to. Without one the runner holds the
		 * only copy: while it is offline nothing can be shown (no canvas copy, no images or files) or moved.
		 */
		storageConnected: z.boolean(),
		quickStart: QuickStart,
		archivedAt: z.string().nullable(),
		updatedAt: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "Workspace" });
export type Workspace = z.infer<typeof Workspace>;

/** Sets a workspace's logo: from a mounted repository's owner on GitHub, or a picture the browser made small. */
export const SetWorkspaceLogoBody = z
	.discriminatedUnion("source", [
		z.object({ source: z.literal("github"), repoId: z.string() }),
		z.object({ source: z.enum(["upload", "file"]), dataUrl: z.string().max(200_000), ref: z.string().max(1000).optional() }),
	])
	.meta({ id: "SetWorkspaceLogoBody" });

export const CreateWorkspaceBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		runnerId: z.string(),
		useGpu: z.boolean().optional(),
		/** The bucket its files sync to; the organization's default (then the host's) when not given. */
		storageBucketId: z.string().optional(),
		/** How many days a closed project is kept before it is deleted, null to keep them; 3 when not given. */
		closedProjectRetentionDays: ClosedProjectRetentionDays.nullable().optional(),
	})
	.meta({ id: "CreateWorkspaceBody" });

export const UpdateWorkspaceBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		/** Moves the workspace to another runner. */
		runnerId: z.string(),
		orgAccess: WorkspaceOrgAccess,
		defaultAgent: z.string().max(40).nullable(),
		defaultModel: z.string().max(80).nullable(),
		defaultEffort: z.string().max(20).nullable(),
		useGpu: z.boolean(),
		/** "Docker inside containers": `docker` and `docker compose` work in the boxes, through a sandboxed daemon of this workspace's own. Needs a runner with Sysbox (`sandboxedDocker`). */
		useDocker: z.boolean(),
		/** "Android emulator (KVM)": the boxes get the runner's `/dev/kvm`. Needs a runner whose machine has it (`kvm`). */
		useKvm: z.boolean(),
		deleteWorktreesWhenDone: z.boolean(),
		/** "Checkout": what a new project gets for each repository. `direct`: the repository's own checkout in `repos/<repo>`, no worktree. */
		checkoutMode: CheckoutMode,
		/** "Edit only with own GitHub access" for the repositories that do not say (DM37). */
		editRequiresOwnAccess: z.boolean(),
		/** Days after closing that a closed project is deleted for good, at most 30; null keeps closed projects. */
		closedProjectRetentionDays: ClosedProjectRetentionDays.nullable(),
		autoApproveSpec: z.boolean(),
		autoPush: z.boolean(),
		/** Needs `autoPush`: turning this on turns that on, and turning that off turns this off. */
		autoOpenPr: z.boolean(),
		prProjectContext: z.boolean(),
		autoResume: z.boolean(),
		verificationDepth: VerificationDepth,
		mergeQueueWaitForChecks: z.boolean(),
		limits: WorkspaceLimits,
		/** Push every canvas commit of this workspace to this https git remote; null turns it off. */
		historyRemote: z.string().trim().max(300).nullable(),
	})
	.partial()
	.meta({ id: "UpdateWorkspaceBody" });

export const ShareMember = z
	.object({
		userId: z.string(),
		name: z.string(),
		email: z.string(),
		orgRole: OrgRole,
		/** Effective role on this workspace, or null when they have no access. */
		role: WorkspaceRole.nullable(),
		/** Set when the role comes from an explicit grant rather than org-wide access. */
		explicit: z.boolean(),
	})
	.meta({ id: "ShareMember" });
export type ShareMember = z.infer<typeof ShareMember>;

export const Share = z.object({ orgName: z.string(), orgAccess: WorkspaceOrgAccess, members: z.array(ShareMember) }).meta({ id: "Share" });
export const SetShareRoleBody = z.object({ role: z.enum(["editor", "viewer"]).nullable() }).meta({ id: "SetShareRoleBody" });
export const ShareInviteBody = z.object({ email: Email, role: z.enum(["editor", "viewer"]).default("editor") }).meta({ id: "ShareInviteBody" });
export const ShareInviteResult = z
	.object({
		/** `granted`: an existing member now has the role. `invited`: an invite was sent. */
		outcome: z.enum(["granted", "invited"]),
		url: z.string().nullable(),
	})
	.meta({ id: "ShareInviteResult" });

export const HistoryCommit = z.object({ sha: z.string(), short: z.string(), message: z.string(), author: z.string(), date: z.string(), isHead: z.boolean() }).meta({ id: "HistoryCommit" });
export const History = z.object({ head: z.string().nullable(), dirty: z.array(z.string()), commits: z.array(HistoryCommit) }).meta({ id: "History" });
export const SaveHistoryBody = z.object({ message: z.string().max(200).optional(), container: z.string().optional() }).meta({ id: "SaveHistoryBody" });
export const HistoryResult = z.object({ sha: z.string().nullable() }).meta({ id: "HistoryResult" });

export const CreateUploadBody = z
	.object({
		name: z.string().min(1).max(200),
		size: z.number().int().min(0),
		contentType: z.string().max(120).default("application/octet-stream"),
		container: z.string().optional(),
		/** `uploads` for canvas files, `attachments` for files attached to a chat message or a spec request. */
		purpose: z.enum(["uploads", "attachments"]).default("uploads"),
		/** `uploads`: an attachment that also goes to the workspace's Uploads, so it is kept as `uploads/<id>-<name>` like a canvas file, not under `.yard/attachments/`. */
		place: z.enum(["uploads"]).optional(),
		/** A file pasted or dropped into a conversation: kept as `uploads/messages/<conversation id>/<name>`, for its members. */
		conversation: z.string().optional(),
	})
	.meta({ id: "CreateUploadBody" });

export const UploadTicket = z
	.object({
		id: z.string(),
		/** `bucket`: PUT the bytes to `url` (a signed bucket URL). `relay`: PUT them to `url` on the API, which passes them to the runner. */
		mode: z.enum(["bucket", "relay"]),
		url: z.string(),
		/** Where the file will be inside the workspace. */
		path: z.string(),
	})
	.meta({ id: "UploadTicket" });
export const UploadResult = z.object({ path: z.string(), size: z.number() }).meta({ id: "UploadResult" });

/** `agent`: a chat's agent running as its own CLI (`POST /v1/chats/{id}/terminal`), not a shell; its chat ends it. */
/**
 * The folder a shell starts in, under its box's working folder (a worktree's repository: `my-repo`). Plain names only:
 * no `..`, no absolute path. The shell changes into it inside the box; one that is not there leaves it where the box starts.
 */
export const TerminalCwd = z
	.string()
	.max(200)
	.regex(/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/)
	.refine((v) => v.split("/").every((part) => part !== "." && part !== ".."), "Must not contain . or .. segments");
/** `cwd`: the folder it started in, when not the box's own (older terminals have none). */
export const Terminal = z.object({ id: z.string(), container: z.string().nullable(), cwd: z.string().nullable().optional(), title: z.string(), agent: z.object({ chatId: z.string() }).optional() }).meta({ id: "Terminal" });
/** `new` opens another terminal next to the ones already open there, instead of answering with the open one. `cwd`: where it starts. */
export const CreateTerminalBody = z.object({ container: z.string().optional(), cwd: TerminalCwd.optional(), new: z.boolean().optional() }).meta({ id: "CreateTerminalBody" });

const BoxUsage = z.object({
	/** Project slug; null for the workspace's own container. */
	container: z.string().nullable(),
	running: z.boolean(),
	cpuPercent: z.number().nullable(),
	memBytes: z.number().nullable(),
	memLimitBytes: z.number().nullable(),
	netRxBytes: z.number().nullable(),
	netTxBytes: z.number().nullable(),
	pids: z.number().nullable(),
	/** The most memory it used since it started (cgroup `memory.peak`); null when not measured. */
	memPeakBytes: z.number().nullable(),
	/** Processes the kernel ended in it for memory in the last 24 hours, and the newest one. */
	oomKills24h: z.number().int(),
	lastOomKill: z.object({ command: z.string().nullable(), at: z.string() }).nullable(),
});
/** What a workspace is using right now. `supported` is false on a runner without containers, where only the disk numbers are real. */
export const WorkspaceUsage = z
	.object({
		supported: z.boolean(),
		measuredAt: z.string(),
		boxes: z.array(BoxUsage),
		gpu: z.array(z.object({ name: z.string(), utilPercent: z.number(), memUsedBytes: z.number(), memTotalBytes: z.number() })),
		disk: z.object({ totalBytes: z.number(), workspaceBytes: z.number(), reposBytes: z.number(), archivedBytes: z.number(), projects: z.array(z.object({ slug: z.string(), bytes: z.number() })), /** Closed projects, in the archive. */ archived: z.array(z.object({ slug: z.string(), bytes: z.number() })) }),
		limits: WorkspaceLimits,
	})
	.meta({ id: "WorkspaceUsage" });
export type WorkspaceUsage = z.infer<typeof WorkspaceUsage>;

export const UnarchiveBody = z.object({ runnerId: z.string().optional() }).meta({ id: "UnarchiveBody" });

/** Everything an organization's workspaces use, from the runners that are online. */
export const OrgUsage = z
	.object({
		measuredAt: z.string(),
		totals: z.object({ runnersOnline: z.number().int(), containersRunning: z.number().int(), cpuPercent: z.number(), memBytes: z.number(), diskBytes: z.number() }),
		workspaces: z.array(
			z.object({
				id: z.string(),
				name: z.string(),
				slug: z.string(),
				runner: z.object({ id: z.string(), name: z.string(), online: z.boolean() }).nullable(),
				usage: WorkspaceUsage.nullable(),
				error: z.string().nullable(),
			}),
		),
		/** Free names on the public edge and the traffic through it this month; null while there is no edge. */
		publicHosting: EdgeOrgUsage.nullable(),
	})
	.meta({ id: "OrgUsage" });

export const ProcessList = z
	.object({
		supported: z.boolean(),
		processes: z.array(z.object({ pid: z.number().int(), user: z.string(), elapsed: z.string(), rssBytes: z.number(), command: z.string() })),
	})
	.meta({ id: "ProcessList" });
export const KillProcessBody = z.object({ container: z.string().optional(), pid: z.number().int().min(2) }).meta({ id: "KillProcessBody" });

export const LinkPreviewBody = z.object({ url: z.string().url().max(2000) }).meta({ id: "LinkPreviewBody" });
export const LinkPreview = z
	.object({
		url: z.string(),
		title: z.string().nullable(),
		description: z.string().nullable(),
		image: z.string().nullable(),
		site: z.string().nullable(),
		/** Whether the page's headers (`X-Frame-Options`, `frame-ancestors`) let other sites show it in a frame. Unknown when missing. */
		frameable: z.boolean().optional(),
	})
	.meta({ id: "LinkPreview" });

export const SnapshotLink = z.object({ url: z.string().nullable(), lastSyncedAt: z.string().nullable() }).meta({ id: "SnapshotLink" });

/** Upload limits, enforced by the API and mirrored by the client. */
export const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
export const UPLOAD_RELAY_MAX_BYTES = 50 * 1024 * 1024;
