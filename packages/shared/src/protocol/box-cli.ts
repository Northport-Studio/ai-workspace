/**
 * The `yard` command inside a box (`docker/box/yard.ts`). It holds no API key:
 * it leaves a request in `<run dir>/cli/`, the runner relays it over its link
 * as `box.call`, and the API answers for the person and workspace the box
 * session names. Only the operations below exist; there is no general way to
 * call the API from a box.
 */
import { z } from "zod";
import { AppName, AppSpec } from "./hoster.ts";
import { TestConfigBody } from "../contract/tests.ts";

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

export const BoxCliOp = z.discriminatedUnion("op", [
	z.object({ op: z.literal("whoami") }),
	z.object({ op: z.literal("repos.list") }),
	z.object({ op: z.literal("projects.list") }),
	/** In a project's box the project is always that one; in the workspace's box it must be named. */
	z.object({ op: z.literal("worktrees.list"), project: Slug.optional() }),
	z.object({ op: z.literal("worktrees.add"), project: Slug.optional(), repo: RepoSlug, readonly: z.boolean().optional() }),
	/** Refreshes `origin/*` in a project's checkouts (one, or all of them): Yard fetches, the box needs no token. */
	z.object({ op: z.literal("worktrees.fetch"), project: Slug.optional(), repo: RepoSlug.optional() }),
	/** A project's apps on its hoster (`yard app …`). Without `app`, an action is for every app of the project. */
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
	z.object({ op: z.literal("tests.compare"), project: Slug.optional(), repo: RepoSlug, cached: z.boolean().optional(), criterion: z.string().min(1).max(1000).optional(), job: z.string().uuid().optional() }),
]);
export type BoxCliOp = z.infer<typeof BoxCliOp>;

/** What the box writes. `session` is `$YARD_BOX_SESSION`, handed to the turn or terminal the command runs in. */
export const BoxCliRequest = z.object({ session: z.string().min(1).max(2048), request: BoxCliOp });
export type BoxCliRequest = z.infer<typeof BoxCliRequest>;

export const BoxCliResult = z.union([z.object({ ok: z.literal(true), data: z.unknown() }), z.object({ ok: z.literal(false), code: z.string(), error: z.string() })]);
export type BoxCliResult = z.infer<typeof BoxCliResult>;
