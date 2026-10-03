/**
 * The hoster's contract: a separate daemon that runs hosted environments
 * ("apps") under a wildcard domain; see docs/hoster.md. The link
 * (`/ws/hoster`) is live: hello with a device proof, welcome, ping. The app
 * frames below are settled but not used yet (hoster.md, Order of work 2–7).
 */
import { z } from "zod";
import { LinkDevice } from "./link.ts";

export const HOSTER_PROTOCOL_VERSION = 1;

/** First frame from a hoster, like a runner's hello. */
export const HosterHello = z.object({
	type: z.literal("hello"),
	protocol: z.number().int(),
	version: z.string(),
	/** Domain under which apps are published: each gets `<subdomain>.<domain>`. */
	domain: z.string().max(253),
	tls: z.enum(["off", "manual", "dns01", "http01"]),
	capabilities: z.object({ maxApps: z.number().int(), buildCpus: z.number(), memoryMb: z.number().int(), os: z.string().max(40), arch: z.string().max(40), hostname: z.string().max(255) }),
	/** The machine, proven by the `challenge` / `proof` that follows (as for runners). */
	device: LinkDevice.optional(),
});
export type HosterHelloMessage = z.infer<typeof HosterHello>;

/** Frames on `/ws/hoster` in this slice: hello, challenge, proof, welcome, ping, pong. */
export const HosterLinkMessage = z.discriminatedUnion("type", [
	HosterHello,
	z.object({ type: z.literal("challenge"), nonce: z.string().min(16).max(128) }),
	z.object({ type: z.literal("proof"), signature: z.string().min(40).max(200) }),
	z.object({ type: z.literal("welcome"), hosterId: z.string(), serverTime: z.string() }),
	z.object({ type: z.literal("ping"), t: z.number() }),
	z.object({ type: z.literal("pong"), t: z.number() }),
]);
export type HosterLinkMessage = z.infer<typeof HosterLinkMessage>;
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
