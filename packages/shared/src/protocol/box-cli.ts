/**
 * The `yard` command inside a box (`docker/box/yard.ts`). It holds no API key:
 * it leaves a request in `<run dir>/cli/`, the runner relays it over its link
 * as `box.call`, and the API answers for the person and workspace the box
 * session names. Only the operations below exist; there is no general way to
 * call the API from a box.
 */
import { z } from "zod";

/** Where requests go, under the box's run directory (`/run/yard` in a Docker box). */
export const BOX_CLI_DIR = "cli";
export const BoxCliRequestName = /^[A-Za-z0-9_-]{1,64}\.json$/;

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "not a project name");
/** A repository's directory name, as under `repos/`. */
const RepoSlug = z
	.string()
	.regex(/^[A-Za-z0-9._-]{1,100}$/)
	.refine((r) => r !== "." && r !== "..", "not a repository");

export const BoxCliOp = z.discriminatedUnion("op", [
	z.object({ op: z.literal("whoami") }),
	z.object({ op: z.literal("repos.list") }),
	z.object({ op: z.literal("projects.list") }),
	/** In a project's box the project is always that one; in the workspace's box it must be named. */
	z.object({ op: z.literal("worktrees.list"), project: Slug.optional() }),
	z.object({ op: z.literal("worktrees.add"), project: Slug.optional(), repo: RepoSlug, readonly: z.boolean().optional() }),
	/** Refreshes `origin/*` in a project's checkouts (one, or all of them): Yard fetches, the box needs no token. */
	z.object({ op: z.literal("worktrees.fetch"), project: Slug.optional(), repo: RepoSlug.optional() }),
]);
export type BoxCliOp = z.infer<typeof BoxCliOp>;

/** What the box writes. `session` is `$YARD_BOX_SESSION`, handed to the turn or terminal the command runs in. */
export const BoxCliRequest = z.object({ session: z.string().min(1).max(2048), request: BoxCliOp });
export type BoxCliRequest = z.infer<typeof BoxCliRequest>;

export const BoxCliResult = z.union([z.object({ ok: z.literal(true), data: z.unknown() }), z.object({ ok: z.literal(false), code: z.string(), error: z.string() })]);
export type BoxCliResult = z.infer<typeof BoxCliResult>;
