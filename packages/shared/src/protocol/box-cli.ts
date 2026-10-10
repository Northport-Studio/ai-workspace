/**
 * The `yard` command inside a box (`docker/box/yard.ts`). It holds no API key:
 * it leaves a request in `<run dir>/cli/`, the runner relays it over its link
 * as `box.call`, and the API answers for the person and workspace the box
 * session names. Only the operations below exist; there is no general way to
 * call the API from a box.
 */
import { z } from "zod";
import { AppName, AppSpec } from "./hosting.ts";
import { TestConfigBody } from "../contract/tests.ts";
import { CreateCronMonitorBody, CreateFlowBody, EnvVarName, PatchFlowBody } from "../contract/monitors.ts";

/** Where requests go, under the box's run directory (`/run/yard` in a Docker box). */
export const BOX_CLI_DIR = "cli";
export const BoxCliRequestName = /^[A-Za-z0-9_-]{1,64}\.json$/;

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "not a project name");
/** A repository's directory name, as under `repos/`. */
const RepoSlug = z
	.string()
	.regex(/^[A-Za-z0-9._-]{1,100}$/)
	.refine((r) => r !== "." && r !== "..", "not a repository");

/** `<repo>/<app>`. */
const AppRef = z.object({ repo: RepoSlug, name: AppName });

/** The HEAD of each worktree in the task directory when something was verified: `{ "<repo>": "<sha>" }`. */
const Commits = z.record(RepoSlug, z.string().regex(/^[0-9a-f]{7,64}$/)).refine((c) => Object.keys(c).length <= 50, "too many repositories");

export const BoxCliOp = z.discriminatedUnion("op", [
	z.object({ op: z.literal("whoami") }),
	z.object({ op: z.literal("repos.list") }),
	z.object({ op: z.literal("projects.list") }),
	/**
	 * `yard project create`: a follow-up project, set up but not started, with its spec draft seeded from
	 * `instructions`. Each repository gets a fresh `ctr/<slug>` branch from `base` (default: the repository's default
	 * branch, fetched first). `repos` and `blockIds` default to those of `followUpOf`, the calling project (always the
	 * box's own in a project's box). `attachments` are files under the workspace home it should get.
	 */
	z.object({
		op: z.literal("projects.create"),
		title: z.string().trim().min(1).max(80),
		instructions: z.string().trim().min(1).max(20_000),
		repos: z.array(RepoSlug).max(20).optional(),
		base: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
			.optional(),
		blockIds: z.array(z.string().max(100)).max(100).optional(),
		attachments: z.array(z.string().min(1).max(500)).max(20).optional(),
		followUpOf: Slug.optional(),
	}),
	/**
	 * `yard project message <project>`: a message from this project's agent to another open project of the workspace,
	 * in that project's first chat, marked as coming from this one. With `wake` (the default) it starts that project's
	 * agent on it (after the current turn when it is busy); without, or when that project is not started yet, it is only
	 * posted. A turn that a project message started never wakes another agent.
	 */
	z.object({ op: z.literal("projects.message"), to: Slug, text: z.string().trim().min(1).max(20_000), wake: z.boolean().optional() }),
	/**
	 * `yard project note <project>`: a Markdown note on another open project's canvas, titled `title` and ending with a
	 * line naming this project. Nothing is posted in its chat and no turn starts.
	 */
	z.object({ op: z.literal("projects.note"), to: Slug, title: z.string().trim().min(1).max(80), markdown: z.string().trim().min(1).max(20_000) }),
	/** In a project's box the project is always that one; in the workspace's box it must be named. */
	z.object({ op: z.literal("worktrees.list"), project: Slug.optional() }),
	z.object({ op: z.literal("worktrees.add"), project: Slug.optional(), repo: RepoSlug, readonly: z.boolean().optional() }),
	/** Refreshes `origin/*` in a project's checkouts (one, or all of them): Yard fetches, the box needs no token. */
	z.object({ op: z.literal("worktrees.fetch"), project: Slug.optional(), repo: RepoSlug.optional() }),
	/** A project's apps on the runner that hosts them (`yard app …`). Without `app`, an action is for every app of the project. */
	z.object({ op: z.literal("apps.list"), project: Slug.optional() }),
	z.object({ op: z.enum(["apps.start", "apps.stop", "apps.restart"]), project: Slug.optional(), app: AppRef.optional() }),
	z.object({ op: z.literal("apps.reset"), project: Slug.optional(), app: AppRef.optional(), keepData: z.boolean().optional() }),
	z.object({ op: z.literal("apps.logs"), project: Slug.optional(), app: AppRef, tail: z.number().int().min(1).max(2000).optional(), since: z.number().int().min(0).optional() }),
	z.object({ op: z.literal("apps.db.tables"), project: Slug.optional(), app: AppRef }),
	z.object({ op: z.literal("apps.db.rows"), project: Slug.optional(), app: AppRef, table: z.string().min(1).max(200), limit: z.number().int().min(1).max(500).optional(), offset: z.number().int().min(0).optional() }),
	z.object({ op: z.literal("apps.db.query"), project: Slug.optional(), app: AppRef, sql: z.string().min(1).max(20_000) }),
	z.object({ op: z.literal("apps.config.show"), project: Slug.optional(), repo: RepoSlug.optional() }),
	/** Writes a project-layer app; people promote it to the workspace. */
	z.object({ op: z.literal("apps.config.set"), project: Slug.optional(), repo: RepoSlug, name: AppName, spec: AppSpec }),
	/**
	 * `yard run --memory`: this box borrows memory for a check run, up to the workspace's "check runs may use up to"
	 * (the default size). `lower` gives one raise back when the command ends.
	 */
	z.object({ op: z.literal("box.memory.raise"), memoryMb: z.number().int().min(256).max(4_194_304).optional() }),
	z.object({ op: z.literal("box.memory.lower") }),
	/** A short-lived ticket for one of this project's `team` app URLs, for `curl -H` or `yard-shot`. */
	z.object({ op: z.literal("apps.ticket"), project: Slug.optional(), url: z.string().url().max(2000) }),
	/**
	 * The project's acceptance criteria (`yard criteria`), numbered as in spec.md. Ticking one (`index` from 1) stores
	 * the tick with the worktrees' commits on the API; opening one unticks it with its `Open:` reason.
	 */
	z.object({ op: z.literal("criteria.list"), project: Slug.optional() }),
	z.object({ op: z.literal("criteria.tick"), project: Slug.optional(), index: z.number().int().min(1).max(1000), note: z.string().max(2000).optional(), commits: Commits }),
	z.object({ op: z.literal("criteria.untick"), project: Slug.optional(), index: z.number().int().min(1).max(1000), reason: z.string().trim().min(1).max(1000) }),
	/**
	 * The project's stage (`yard spec status`), and setting it (`yard spec status done`). Only `done` can be set: from
	 * an agent turn it is applied when that turn ends well, from a person's terminal at once, as **Mark done**.
	 */
	z.object({ op: z.literal("spec.status"), project: Slug.optional() }),
	z.object({ op: z.literal("spec.setStatus"), project: Slug.optional(), status: z.literal("done") }),
	/** What a `yard check -- <command>` returned, with the commits it ran on. */
	z.object({ op: z.literal("checks.record"), project: Slug.optional(), command: z.string().min(1).max(2000), exitCode: z.number().int(), durationMs: z.number().int().min(0), outputTail: z.string().max(8192), commits: Commits }),
	/** How Yard runs a repository's tests in this workspace (`yard tests config show`). */
	z.object({ op: z.literal("tests.config.show"), project: Slug.optional(), repo: RepoSlug }),
	/** Sets it for the workspace (there is no project layer: a baseline is the workspace's). */
	z.object({ op: z.literal("tests.config.set"), project: Slug.optional(), repo: RepoSlug, config: TestConfigBody }),
	/** Takes a baseline at the head of the workspace's branch. `job`: where one started earlier is. */
	z.object({ op: z.literal("tests.baseline"), project: Slug.optional(), repo: RepoSlug, job: z.string().uuid().optional() }),
	/**
	 * Runs the project's checkout and compares it with the baseline. `cached`: the last run instead. `criterion`:
	 * the spec criterion this run is about, marked blocked by the base branch when only the base's failures remain.
	 */
	/**
	 * `yard feedback`: an agent reports something its environment lacks to the people who build Yard, when the
	 * organization lets agents do so. Stored as the person's, marked as sent by an agent.
	 */
	z.object({ op: z.literal("feedback"), title: z.string().trim().min(1).max(140), details: z.string().trim().max(5000).default(""), area: z.enum(["environment"]).optional() }),
	/**
	 * Monitors of the workspace (`yard flow|cron|env|insight`), with the same checks as the routes: viewers read,
	 * editors write and run. Ids are the monitors' own (`flw_…`, `cmon_…`, `ibrd_…`); an environment may be named.
	 */
	z.object({ op: z.literal("monitors.flows.list") }),
	z.object({ op: z.literal("monitors.flows.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.flows.create"), flow: CreateFlowBody }),
	z.object({ op: z.literal("monitors.flows.update"), id: z.string().max(64), patch: PatchFlowBody }),
	/** Runs a flow now; a long one answers `pending` with a `job` to ask again with. */
	z.object({ op: z.literal("monitors.flows.run"), id: z.string().max(64), environment: z.string().max(64).optional(), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("monitors.flows.runs"), id: z.string().max(64), limit: z.number().int().min(1).max(100).optional() }),
	z.object({ op: z.literal("monitors.runs.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.cron.list") }),
	z.object({ op: z.literal("monitors.cron.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("monitors.cron.create"), monitor: CreateCronMonitorBody }),
	z.object({ op: z.literal("monitors.env.list") }),
	/** Sets a variable; a secret's value is never shown again. The environment is created when `create` is set. */
	z.object({ op: z.literal("monitors.env.set"), environment: z.string().min(1).max(64), name: EnvVarName, value: z.string().max(10_000), secret: z.boolean().optional(), create: z.boolean().optional() }),
	/** `yard incident …`: the workspace's incidents (status pages), an update, and an AI postmortem draft for review. */
	z.object({ op: z.literal("incidents.list") }),
	z.object({ op: z.literal("incidents.show"), id: z.string().max(64) }),
	z.object({ op: z.literal("incidents.update"), id: z.string().max(64), status: z.enum(["investigating", "identified", "monitoring", "resolved"]), body: z.string().trim().min(1).max(10_000) }),
	z.object({ op: z.literal("incidents.postmortem"), id: z.string().max(64), kind: z.enum(["brief", "postmortem"]).optional(), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("insights.list") }),
	z.object({ op: z.literal("insights.ask"), board: z.string().max(64), question: z.string().trim().min(3).max(1000), job: z.string().uuid().optional() }),
	z.object({ op: z.literal("tests.compare"), project: Slug.optional(), repo: RepoSlug, cached: z.boolean().optional(), criterion: z.string().min(1).max(1000).optional(), job: z.string().uuid().optional() }),
]);
export type BoxCliOp = z.infer<typeof BoxCliOp>;

/** What the box writes. `session` is `$YARD_BOX_SESSION`, handed to the turn or terminal the command runs in. */
export const BoxCliRequest = z.object({ session: z.string().min(1).max(2048), request: BoxCliOp });
export type BoxCliRequest = z.infer<typeof BoxCliRequest>;

export const BoxCliResult = z.union([z.object({ ok: z.literal(true), data: z.unknown() }), z.object({ ok: z.literal(false), code: z.string(), error: z.string() })]);
export type BoxCliResult = z.infer<typeof BoxCliResult>;
