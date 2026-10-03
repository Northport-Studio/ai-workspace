/**
 * Typed method tables for the runner link. `runnerMethods` are called by the
 * API on a runner; `apiMethods` by a runner on the API. Both sides validate
 * params and results against these schemas.
 */
import { z } from "zod";
import { defineMethod, RunnerCapabilities } from "./link.ts";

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

/** Per-call git credentials. Never persisted on the runner. */
export const GitAuth = z.object({ token: z.string(), username: z.string().optional() });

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

export const GitStatus = z.object({
	branch: z.string().nullable(),
	head: z.string().nullable(),
	dirty: z.number().int(),
	ahead: z.number().int(),
	behind: z.number().int(),
	upstream: z.string().nullable(),
	additions: z.number().int(),
	deletions: z.number().int(),
});
export type GitStatus = z.infer<typeof GitStatus>;

const Empty = z.object({});
const OkResult = z.object({ ok: z.literal(true) });

/** A canvas document: the workspace's, or one container's. */
export const DocRef = z.object({ workspaceId: z.string(), container: z.string().nullable().default(null) });
export type DocRef = z.infer<typeof DocRef>;

export const BoxRef = z.object({ workspaceId: z.string(), container: z.string().optional() });
export type BoxRef = z.infer<typeof BoxRef>;

export const runnerMethods = {
	"runner.info": defineMethod(Empty, RunnerCapabilities),

	/** `gpu` records whether this workspace's boxes get the machine's GPU; changing it restarts them. */
	"workspace.provision": defineMethod(
		z.object({
			workspaceId: z.string(),
			orgId: z.string(),
			gpu: z.boolean().optional(),
			/** Ceilings for each of the workspace's boxes; changing them restarts the boxes. Omitted: left as they are. */
			limits: z.object({ cpus: z.number().nullable(), memoryMb: z.number().nullable() }).optional(),
			/** What the boxes call themselves (`hostname`): the workspace's slug. */
			hostname: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
		}),
		WorkspaceAccount,
	),
	/** What the workspace's boxes use right now, and how much disk its directories take. */
	"workspace.usage": defineMethod(
		z.object({ workspaceId: z.string(), containers: z.array(z.string()).max(200) }),
		z.object({
			supported: z.boolean(),
			boxes: z.array(z.object({ container: z.string().nullable(), running: z.boolean(), cpuPercent: z.number().nullable(), memBytes: z.number().nullable(), memLimitBytes: z.number().nullable(), netRxBytes: z.number().nullable(), netTxBytes: z.number().nullable(), pids: z.number().nullable() })),
			gpu: z.array(z.object({ name: z.string(), utilPercent: z.number(), memUsedBytes: z.number(), memTotalBytes: z.number() })),
			disk: z.object({ totalBytes: z.number(), workspaceBytes: z.number(), reposBytes: z.number(), archivedBytes: z.number(), projects: z.array(z.object({ slug: z.string(), bytes: z.number() })), archived: z.array(z.object({ slug: z.string(), bytes: z.number() })) }),
		}),
	),
	/** Stops the workspace's box and every project's. Each starts again, with current settings, when next used. Boxes with a terminal or an agent turn in them are left alone unless `force`. */
	"workspace.stopBoxes": defineMethod(z.object({ workspaceId: z.string(), force: z.boolean().default(false) }), z.object({ stopped: z.number().int(), skipped: z.number().int() })),
	"box.processes": defineMethod(BoxRef, z.object({ supported: z.boolean(), processes: z.array(z.object({ pid: z.number().int(), user: z.string(), elapsed: z.string(), rssBytes: z.number(), command: z.string() })) })),
	"box.kill": defineMethod(BoxRef.extend({ pid: z.number().int().min(2) }), OkResult),
	/** Puts an archived workspace back: provisions it and, when this runner still has its archived home, moves that back in. */
	"workspace.unarchive": defineMethod(z.object({ workspaceId: z.string(), orgId: z.string() }), z.object({ restored: z.boolean() })),
	/** Every workspace that has a home on this runner, so the API can tell it which ones have since moved away. */
	"workspace.list": defineMethod(Empty, z.object({ workspaceIds: z.array(z.string()) })),
	"workspace.status": defineMethod(z.object({ workspaceId: z.string() }), z.object({ provisioned: z.boolean(), account: WorkspaceAccount.nullable() })),

	"box.ensure": defineMethod(BoxRef.extend({ gpu: z.boolean().optional() }), z.object({ boxId: z.string(), running: z.boolean() })),
	"box.stop": defineMethod(BoxRef, OkResult),
	"box.status": defineMethod(BoxRef, z.object({ boxId: z.string(), running: z.boolean() })),

	"fs.list": defineMethod(
		z.object({ root: RootRef, path: z.string().default(""), recursive: z.boolean().default(false), includeHidden: z.boolean().default(false) }),
		z.object({ entries: z.array(FsEntry), truncated: z.boolean() }),
	),
	"fs.stat": defineMethod(z.object({ root: RootRef, path: z.string() }), z.object({ exists: z.boolean(), entry: FsEntry.nullable() })),
	"fs.read": defineMethod(
		z.object({ root: RootRef, path: z.string(), maxBytes: z.number().int().optional(), encoding: z.enum(["auto", "base64"]).default("auto") }),
		z.object({ content: z.string(), encoding: z.enum(["utf8", "base64"]), size: z.number(), truncated: z.boolean() }),
	),
	"fs.write": defineMethod(z.object({ root: RootRef, path: z.string(), content: z.string(), encoding: z.enum(["utf8", "base64"]).default("utf8") }), z.object({ size: z.number() })),
	"fs.mkdir": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.move": defineMethod(z.object({ root: RootRef, from: z.string(), to: z.string() }), OkResult),
	"fs.remove": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.grep": defineMethod(
		z.object({ root: RootRef, query: z.string().min(1).max(200), maxResults: z.number().int().default(200) }),
		z.object({ matches: z.array(z.object({ path: z.string(), line: z.number().int(), text: z.string() })), truncated: z.boolean() }),
	),

	"git.status": defineMethod(z.object({ root: RootRef }), GitStatus),
	"git.log": defineMethod(z.object({ root: RootRef, limit: z.number().int().default(50), range: z.string().optional() }), z.object({ commits: z.array(GitCommit) })),
	"git.files": defineMethod(z.object({ root: RootRef }), z.object({ files: z.array(z.string()), truncated: z.boolean() })),
	"git.diffFiles": defineMethod(z.object({ root: RootRef, target: z.string() }), z.object({ files: z.array(GitFileChange) })),
	"git.diff": defineMethod(
		z.object({ root: RootRef, target: z.string(), path: z.string().optional(), maxLines: z.number().int().default(3000) }),
		z.object({ diff: z.string(), truncated: z.boolean() }),
	),
	"git.commit": defineMethod(z.object({ root: RootRef, message: z.string(), author: GitAuthor }), z.object({ sha: z.string().nullable() })),
	"git.revert": defineMethod(z.object({ root: RootRef, sha: z.string(), author: GitAuthor }), z.object({ sha: z.string() })),
	"git.discard": defineMethod(z.object({ root: RootRef, paths: z.array(z.string()) }), OkResult),
	"git.push": defineMethod(z.object({ root: RootRef, auth: GitAuth, branch: z.string().optional() }), z.object({ branch: z.string() })),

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

	/** Refills a freshly provisioned home from the org bucket (after moving the workspace to this runner). */
	"workspace.restore": defineMethod(z.object({ workspaceId: z.string() }), z.object({ files: z.number().int() })),
	/** `moved`: the workspace now lives on another runner, which backs it up from there; this one only lets go. */
	"workspace.archive": defineMethod(z.object({ workspaceId: z.string(), moved: z.boolean().optional() }), OkResult),
	"workspace.remove": defineMethod(z.object({ workspaceId: z.string() }), OkResult),

	/** Clones a repository under `~/repos/<slug>`, or fetches it when it is already there. */
	"repo.ensure": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), url: z.string(), auth: GitAuth.optional(), /** Stay on this branch instead of the remote's default. */ branch: z.string().optional() }),
		z.object({ defaultBranch: z.string(), head: z.string().nullable() }),
	),
	/** Remote branches of a primary clone, and the one it is checked out at. */
	"repo.branches": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), /** To ask the remote what it has now; without it the answer is from the last fetch. */ auth: GitAuth.optional() }), z.object({ branches: z.array(z.string()), current: z.string() })),
	/** Fetches and puts a primary clone on another branch of its remote. */
	"repo.checkout": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), branch: z.string(), auth: GitAuth.optional() }), z.object({ head: z.string().nullable() })),
	"repo.remove": defineMethod(z.object({ workspaceId: z.string(), slug: z.string() }), OkResult),
	/** What a web page says about itself (title, description, image), fetched inside the workspace's box. */
	"link.preview": defineMethod(
		z.object({ workspaceId: z.string(), url: z.string().max(2000) }),
		z.object({ url: z.string(), title: z.string().nullable(), description: z.string().nullable(), image: z.string().nullable(), site: z.string().nullable() }),
	),

	/** Creates a container: its directory, history repo, worktrees and box. */
	"container.create": defineMethod(
		z.object({
			workspaceId: z.string(),
			slug: z.string(),
			gpu: z.boolean().optional(),
			/** Repositories to check out: a writable worktree on `branch`, or a read-only checkout of the default branch. */
			repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly"]), branch: z.string(), base: z.string() })),
			/** Ids of workspace blocks to copy into the container's canvas. */
			blockIds: z.array(z.string()),
			/** Paths (relative to the workspace home) of attachment files to copy into the container. */
			attachments: z.array(z.string()).default([]),
		}),
		z.object({ path: z.string() }),
	),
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
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Copies (or moves) a file or directory between two roots of one workspace. `toPath` is where it lands; an existing name gets a suffix. */
	"fs.transfer": defineMethod(z.object({ from: RootRef, fromPath: z.string(), to: RootRef, toDir: z.string(), move: z.boolean() }), z.object({ path: z.string(), files: z.number().int() })),
	"container.dropWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	"container.restoreWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Copies workspace blocks into a container's canvas (linking) or container blocks back to the workspace (sync back). */
	"container.copyBlocks": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), direction: z.enum(["link", "syncBack"]), blockIds: z.array(z.string()) }),
		z.object({ copied: z.number().int() }),
	),
	/**
	 * Takes a screenshot inside a box: of a URL (headless Chromium), or of the
	 * box's virtual display. The PNG is written under `uploads/` of the
	 * workspace or container.
	 */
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
	/** Per-worktree branch state for a container. */
	"container.status": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), base: z.string() })) }),
		z.object({
			repos: z.array(z.object({ slug: z.string(), branch: z.string().nullable(), additions: z.number().int(), deletions: z.number().int(), dirty: z.number().int(), commits: z.number().int(), pushed: z.boolean(), unpushed: z.number().int() })),
		}),
	),

	"storage.pull": defineMethod(z.object({ root: RootRef, path: z.string(), url: z.string() }), z.object({ size: z.number() })),
	"sync.now": defineMethod(z.object({ workspaceId: z.string() }), z.object({ uploaded: z.number().int(), bytes: z.number() })),
} as const;

export type RunnerMethod = keyof typeof runnerMethods;

/** Streams the API opens on a runner. Params are validated; chunks are free-form per stream. */
export const AgentTurnParams = z.object({
	workspaceId: z.string(),
	/** Container slug; omit for the workspace agent. */
	container: z.string().optional(),
	turnId: z.string(),
	provider: z.enum(["claude", "codex", "cursor", "fake"]),
	model: z.string().optional(),
	effort: z.string().optional(),
	prompt: z.string(),
	/** The CLI's session id from the previous turn of this chat. */
	resume: z.string().optional(),
	/** The acting person's agent credentials (base64 tar.gz), placed in the box for this turn only. */
	credentials: z.string().optional(),
	/** Instead of `credentials`: the acting person's API key for this provider, handed to the CLI through its environment for this turn only. */
	apiKey: z.string().optional(),
	/** Who the agent's commits are attributed to. */
	author: GitAuthor.optional(),
});
export type AgentTurnParams = z.infer<typeof AgentTurnParams>;

export const runnerStreams = {
	/** Runs one agent turn inside the workspace's or container's box. Chunks out are `AgentEvent`s. */
	"agent.turn": AgentTurnParams,
	/** Signs an agent CLI in, inside a throwaway sandbox. Chunks out are `AgentLoginEvent`s. */
	"agent.login": z.object({ loginId: z.string(), provider: z.enum(["claude", "codex", "cursor", "fake"]) }),
	"pty.open": z.object({
		workspaceId: z.string(),
		container: z.string().optional(),
		terminalId: z.string(),
		cols: z.number().int(),
		rows: z.number().int(),
		/** What the prompt shows instead of the POSIX account and the container id: `alex@asset-library`. */
		user: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).optional(),
		host: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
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

export const SignItem = z.object({ op: z.enum(["put", "get"]), path: z.string(), contentType: z.string().optional() });

export const apiMethods = {
	"api.time": defineMethod(Empty, z.object({ time: z.string() })),
	/** A runner asks for signed bucket URLs for files of a workspace it hosts. The API builds the keys. */
	"storage.sign": defineMethod(
		z.object({ workspaceId: z.string(), items: z.array(SignItem).max(500) }),
		z.object({ urls: z.array(z.object({ path: z.string(), url: z.string() })), configured: z.boolean() }),
	),
} as const;

export type ApiMethod = keyof typeof apiMethods;

/** Events a runner emits. */
export const runnerEvents = {
	"box.status": z.object({ boxId: z.string(), workspaceId: z.string(), container: z.string().nullable(), running: z.boolean() }),
	"fs.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), paths: z.array(z.string()) }),
	"git.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), repo: z.string().nullable() }),
	"canvas.dirty": z.object({ workspaceId: z.string(), container: z.string().nullable(), changes: z.array(z.string()), blocks: z.number().int() }),
	/** A document changed on the runner (a file was edited on disk). Base64 Yjs update. */
	"doc.update": z.object({ workspaceId: z.string(), container: z.string().nullable(), update: z.string() }),
	"history.changed": z.object({ workspaceId: z.string(), container: z.string().nullable(), head: z.string() }),
	"sync.done": z.object({ workspaceId: z.string(), at: z.string(), uploaded: z.number().int() }),
} as const;

export type RunnerEvent = keyof typeof runnerEvents;
