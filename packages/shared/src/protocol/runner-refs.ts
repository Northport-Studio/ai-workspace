/** The refs and records the runner link methods pass around: roots, git, plans, docs, boxes, conflicts, load. */
import { z } from "zod";
import { PlanPath, SheetRef } from "./method-helpers.ts";
import { LiveDocRef } from "./live-docs.ts";
import { ContextManifestEntry } from "../contract/context.ts";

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
