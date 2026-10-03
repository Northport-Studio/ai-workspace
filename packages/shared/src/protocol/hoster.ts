/**
 * Reserved contract for the hoster: a separate daemon that will run hosted
 * environments ("apps") for container worktrees. Nothing implements this
 * yet. It exists so the names, shapes and seams are settled before the
 * feature is built; see docs/hoster.md.
 *
 * Types only. No runtime code imports this file.
 */
import { z } from "zod";

export const HOSTER_PROTOCOL_VERSION = 1;

/** First frame from a hoster, like a runner's hello. */
export const HosterHello = z.object({
	type: z.literal("hello"),
	protocol: z.number().int(),
	version: z.string(),
	/** Domain under which apps are published: each gets `<subdomain>.<domain>`. */
	domain: z.string(),
	capabilities: z.object({ maxApps: z.number().int(), buildCpus: z.number(), memoryMb: z.number().int() }),
});
export type HosterHello = z.infer<typeof HosterHello>;

export const HosterAppKind = z.enum(["service", "static", "dockerfile", "compose"]);

/** How to build and start one app from a worktree's source. */
export const HosterAppSpec = z.object({
	/** The container whose worktree is being hosted, and which of its repositories. */
	containerId: z.string(),
	repo: z.string(),
	name: z.string().min(1),
	kind: HosterAppKind,
	/** Directory inside the repository, when the app is not at its root. */
	workdir: z.string().nullable().default(null),
	build: z.string().nullable().default(null),
	start: z.string().nullable().default(null),
	/** Port the app listens on inside its environment; also its `$PORT`. */
	port: z.number().int().positive().nullable().default(null),
	/** `static`: the directory to publish. */
	publishDir: z.string().nullable().default(null),
	/** `dockerfile` / `compose`: the file to build from, and the service that gets the public URL. */
	file: z.string().nullable().default(null),
	service: z.string().nullable().default(null),
	env: z.record(z.string(), z.string()).default({}),
	visibility: z.enum(["team", "public"]).default("team"),
});
export type HosterAppSpec = z.infer<typeof HosterAppSpec>;

/** A request to (re)create an app. The source arrives as a tarball built by the runner, fetched through a signed URL. */
export const HosterAppRequest = z.object({
	app: HosterAppSpec,
	subdomain: z.string().min(1),
	sourceUrl: z.string(),
	/** sha256 of the tarball: an unchanged source is not rebuilt. */
	sourceSha: z.string(),
});

export const HosterInstanceState = z.enum(["pending", "fetching", "building", "running", "sleeping", "stopped", "error"]);

export const HosterInstanceStatus = z.object({
	id: z.string(),
	containerId: z.string(),
	name: z.string(),
	state: HosterInstanceState,
	url: z.string().nullable(),
	error: z.string().nullable(),
	updatedAt: z.string(),
});
export type HosterInstanceStatus = z.infer<typeof HosterInstanceStatus>;

/** Method names the API will call on a hoster. */
export const HOSTER_METHODS = ["app.create", "app.start", "app.stop", "app.delete", "app.logs", "app.status"] as const;
export type HosterMethod = (typeof HOSTER_METHODS)[number];

/** Events a hoster will emit. */
export const HOSTER_EVENTS = ["app.status", "app.log"] as const;
