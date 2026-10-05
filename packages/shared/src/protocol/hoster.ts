/**
 * The hoster's contract: a separate daemon that runs hosted environments
 * ("apps") under a wildcard domain; see docs/hoster.md. The link
 * (`/ws/hoster`) carries hello with a device proof, welcome, ping, and RPC in
 * both directions with the runner link's framing: the API calls
 * `hosterMethods` (start, stop, logs, the data browser …), the hoster calls
 * `hosterApiMethods` (checking a visitor's ticket), and the hoster emits
 * `hosterEvents` (state changes, log lines).
 */
import { z } from "zod";
import { defineMethod, LinkDevice, LinkEvent, LinkRpcRequest, LinkRpcResponse } from "./link.ts";

/** 2: RPC frames and app methods. A hoster that says 1 is still let in, without apps. */
export const HOSTER_PROTOCOL_VERSION = 2;
export const HOSTER_PROTOCOL_MIN = 1;

/** First frame from a hoster, like a runner's hello. */
export const HosterHello = z.object({
	type: z.literal("hello"),
	protocol: z.number().int(),
	version: z.string(),
	/** Domain under which apps are published: each gets `<subdomain>.<domain>`. */
	domain: z.string().max(253),
	tls: z.enum(["off", "manual", "dns01", "http01"]),
	/** `maxApps` is 0 when the hoster cannot run apps (no Docker). */
	capabilities: z.object({ maxApps: z.number().int(), buildCpus: z.number(), memoryMb: z.number().int(), os: z.string().max(40), arch: z.string().max(40), hostname: z.string().max(255) }),
	/** The machine, proven by the `challenge` / `proof` that follows (as for runners). */
	device: LinkDevice.optional(),
});
export type HosterHelloMessage = z.infer<typeof HosterHello>;

/** Frames on `/ws/hoster`: hello, challenge, proof, welcome, ping, pong, and RPC and events as on the runner link. */
export const HosterLinkMessage = z.discriminatedUnion("type", [
	HosterHello,
	z.object({ type: z.literal("challenge"), nonce: z.string().min(16).max(128) }),
	z.object({ type: z.literal("proof"), signature: z.string().min(40).max(200) }),
	z.object({ type: z.literal("welcome"), hosterId: z.string(), serverTime: z.string() }),
	z.object({ type: z.literal("ping"), t: z.number() }),
	z.object({ type: z.literal("pong"), t: z.number() }),
	LinkRpcRequest,
	LinkRpcResponse,
	LinkEvent,
]);
export type HosterLinkMessage = z.infer<typeof HosterLinkMessage>;
export type HosterHello = z.infer<typeof HosterHello>;

/**
 * `compose` is planned (hoster.md) but not built: an app of that kind is refused when it is saved.
 * `database` runs an engine's official image with a named volume.
 */
export const HosterAppKind = z.enum(["service", "static", "dockerfile", "database"]);
export type HosterAppKind = z.infer<typeof HosterAppKind>;

export const DbEngine = z.enum(["postgres", "mysql", "redis"]);
export type DbEngine = z.infer<typeof DbEngine>;

/** A name used in host names and Docker names: lower case, digits, dashes. */
export const AppName = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, "lower-case letters, digits and dashes, up to 32");

/** A path inside the repository: relative, no `..`, no leading slash. */
const RepoPath = z
	.string()
	.max(300)
	.regex(/^[A-Za-z0-9._@+\-/ ]+$/, "a plain relative path")
	.refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), "a path inside the repository");

const Command = z.string().max(4000);

export const AppPort = z.object({
	/** Part of the host name when the app has several public ports: `<app>-<name>-<project>-<repo>`. */
	name: AppName.default("web"),
	port: z.number().int().min(1).max(65535),
	protocol: z.enum(["http", "ws", "tcp"]).default("http"),
	/** Gets a hosted URL. `tcp` ports are reachable by sibling apps only. */
	public: z.boolean().default(true),
	/** Who may open the URL: `team` needs a Yard sign-in with access to the project, `public` is anyone. Defaults to the app's. */
	visibility: z.enum(["team", "public"]).optional(),
});
export type AppPort = z.infer<typeof AppPort>;

export const AppHealthcheck = z.object({
	/** An HTTP path on the first public port; without it, a TCP connect is the probe. */
	path: z.string().max(300).regex(/^\//).optional(),
	intervalS: z.number().int().min(1).max(300).default(5),
	/** How long a start may take before the app counts as failed. */
	graceS: z.number().int().min(1).max(1800).default(120),
});

/**
 * How to build and start one app. This is what an app config layer stores
 * (`app_config.spec`), and, with the names below, what a hoster is sent.
 */
export const AppSpec = z.object({
	kind: HosterAppKind,
	/** Directory inside the repository, when the app is not at its root. */
	workdir: RepoPath.nullable().default(null),
	setup: Command.nullable().default(null),
	build: Command.nullable().default(null),
	start: Command.nullable().default(null),
	/** `service` / `static`: the image the commands run in. */
	baseImage: z.string().max(200).regex(/^[a-z0-9][a-z0-9._\-/:@]*$/i).nullable().default(null),
	/** `static`: the directory to publish, relative to `workdir`. */
	publishDir: RepoPath.nullable().default(null),
	/** `dockerfile`: the file to build from, relative to `workdir` (default `Dockerfile`). */
	file: RepoPath.nullable().default(null),
	/** `database`: which engine, and its image tag. */
	engine: DbEngine.nullable().default(null),
	version: z.string().max(40).regex(/^[a-z0-9._-]+$/i).nullable().default(null),
	ports: z.array(AppPort).max(8).default([]),
	/** Defaults for this app; `{{secret:NAME}}` and `{{app.<name>.url}}` are filled in at start. */
	env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/), z.string().max(8000)).default({}),
	/** Apps of the same repository started first. */
	dependsOn: z.array(AppName).max(16).default([]),
	/** A `database` app of the same repository, and the variable its URL goes into. */
	databases: z.array(z.object({ app: AppName, env: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/) })).max(8).default([]),
	healthcheck: AppHealthcheck.nullable().default(null),
	/** Named volumes kept across restarts and deleted by Reset. */
	volumes: z.array(z.object({ name: AppName, path: z.string().max(300).regex(/^\//) })).max(8).default([]),
	visibility: z.enum(["team", "public"]).default("team"),
	/** Hides an app inherited from a higher layer. */
	disabled: z.boolean().default(false),
});
export type AppSpec = z.infer<typeof AppSpec>;
export type AppSpecInput = z.input<typeof AppSpec>;

/** What a hoster gets: the spec with the names that place it. */
export const HosterAppSpec = AppSpec.extend({
	/** The container (project) whose worktree is hosted, and which of its repositories. */
	containerId: z.string(),
	repo: z.string(),
	name: AppName,
});
export type HosterAppSpec = z.infer<typeof HosterAppSpec>;

export const HosterInstanceState = z.enum(["pending", "fetching", "building", "starting", "running", "sleeping", "stopped", "error"]);
export type HosterInstanceState = z.infer<typeof HosterInstanceState>;

/** A database's credentials: generated once by the API, sealed there, sent with each start, never stored on the hoster. */
export const DbCredentials = z.object({ user: z.string().max(63), password: z.string().max(200), database: z.string().max(63) });
export type DbCredentials = z.infer<typeof DbCredentials>;

/** A request to (re)start an app. The source arrives as a tarball built by the runner, fetched through a signed URL. */
export const HosterAppRequest = z.object({
	instanceId: z.string(),
	app: HosterAppSpec,
	/** The project's Docker network: apps reach each other by name on it. */
	network: z.string().regex(/^[a-z0-9_.-]{1,64}$/),
	/** One host per public port. */
	hosts: z.array(z.object({ port: AppName, host: z.string().max(253), visibility: z.enum(["team", "public"]) })),
	/** The env the app runs with, resolved by the API; `secret` names are redacted from logs. */
	env: z.record(z.string(), z.string()),
	secretNames: z.array(z.string()).default([]),
	/** No source for a `database` app. */
	source: z.object({ url: z.string(), sha: z.string() }).nullable(),
	/** The volume names this instance mounts (`yard-vol-…`), decided by the API so Reset can name them. */
	volumes: z.array(z.object({ volume: z.string().regex(/^[a-z0-9_.-]{1,128}$/), path: z.string() })).default([]),
	db: DbCredentials.nullable().default(null),
});
export type HosterAppRequest = z.infer<typeof HosterAppRequest>;

export const AppLogLine = z.object({
	seq: z.number().int(),
	t: z.number(),
	/** `build` lines come from fetching and building, `run` from the app itself, `system` from the hoster. */
	stream: z.enum(["build", "run", "system"]),
	text: z.string(),
});
export type AppLogLine = z.infer<typeof AppLogLine>;

export const HosterInstanceStatus = z.object({
	instanceId: z.string(),
	state: HosterInstanceState,
	error: z.string().nullable(),
	sourceSha: z.string().nullable(),
});
export type HosterInstanceStatus = z.infer<typeof HosterInstanceStatus>;

export const DbTable = z.object({ schema: z.string(), name: z.string(), rows: z.number().nullable() }).meta({ id: "DbTable" });
export type DbTable = z.infer<typeof DbTable>;
export const DbRows = z
	.object({
		columns: z.array(z.string()),
		rows: z.array(z.array(z.string().nullable())),
		/** More rows exist than were returned. */
		truncated: z.boolean(),
	})
	.meta({ id: "DbRows" });
export type DbRows = z.infer<typeof DbRows>;

const DbTarget = z.object({ instanceId: z.string(), engine: DbEngine, db: DbCredentials.nullable() });
const Ok = z.object({ ok: z.literal(true) });

/** Methods the API calls on a hoster. */
export const hosterMethods = {
	/** Fetches, builds (unless the source sha is the one already built) and starts. Answers once the work is under way. */
	"app.start": defineMethod(HosterAppRequest, HosterInstanceStatus),
	"app.restart": defineMethod(HosterAppRequest, HosterInstanceStatus.extend({ rebuilt: z.boolean() })),
	"app.stop": defineMethod(z.object({ instanceId: z.string() }), Ok),
	/** Removes the container, image and logs; and the volumes named, unless they are to be kept. */
	"app.reset": defineMethod(z.object({ instanceId: z.string(), volumes: z.array(z.string()), keepData: z.boolean() }), Ok),
	/** Removes the project's network once its apps are gone. */
	"app.network.remove": defineMethod(z.object({ network: z.string() }), Ok),
	"app.status": defineMethod(z.object({ instanceIds: z.array(z.string()) }), z.object({ instances: z.array(HosterInstanceStatus) })),
	/** The ring, or the last run's file when the ring is empty (after a hoster restart). */
	"app.logs": defineMethod(z.object({ instanceId: z.string(), since: z.number().int().default(0), tail: z.number().int().min(1).max(2000).default(500) }), z.object({ lines: z.array(AppLogLine) })),
	/** Do the paths an app needs exist in this source? Drives "Not on this branch". */
	"app.preflight": defineMethod(
		z.object({ source: z.object({ url: z.string(), sha: z.string() }), apps: z.array(z.object({ name: z.string(), paths: z.array(z.string()) })) }),
		z.object({ apps: z.array(z.object({ name: z.string(), missing: z.array(z.string()) })) }),
	),
	"app.db.tables": defineMethod(DbTarget, z.object({ tables: z.array(DbTable) })),
	"app.db.rows": defineMethod(DbTarget.extend({ table: z.string().max(200), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(500).default(50) }), DbRows),
	/** Read only: a transaction that cannot write, a row cap and a timeout. */
	"app.db.query": defineMethod(DbTarget.extend({ sql: z.string().min(1).max(20_000), limit: z.number().int().min(1).max(500).default(500) }), DbRows),
} as const;
export type HosterMethod = keyof typeof hosterMethods;
export const HOSTER_METHODS = Object.keys(hosterMethods) as HosterMethod[];

/** Methods a hoster calls on the API. */
export const hosterApiMethods = {
	/** Is this visitor's ticket good for this host? Answers who it is for and until when. */
	"auth.check": defineMethod(z.object({ ticket: z.string().max(2048), host: z.string().max(253) }), z.object({ ok: z.boolean(), userId: z.string().nullable(), expiresAt: z.number().nullable() })),
} as const;
export type HosterApiMethod = keyof typeof hosterApiMethods;

/** Events a hoster emits. */
export const hosterEvents = {
	"app.status": HosterInstanceStatus,
	"app.log": z.object({ instanceId: z.string(), lines: z.array(AppLogLine) }),
} as const;
export type HosterEvent = keyof typeof hosterEvents;
export const HOSTER_EVENTS = Object.keys(hosterEvents) as HosterEvent[];

/** The header and the path a ticket travels in to an app host (`/v1/hosted/auth/ticket`). */
export const HOSTED_TICKET_HEADER = "x-yard-ticket";
export const HOSTED_AUTH_PATH = "/__yard/auth";
export const HOSTED_COOKIE = "__yard_app";

/** Docker names the API and the hoster agree on. */
export const hostedNames = {
	container: (instanceId: string) => `yard-app-${instanceId.replace(/_/g, "-")}`,
	network: (containerId: string) => `yard-net-${containerId.replace(/_/g, "-")}`,
	volume: (containerId: string, repo: string, app: string, name = "data") => `yard-vol-${containerId}-${repo}-${app}${name === "data" ? "" : `-${name}`}`.toLowerCase().replace(/[^a-z0-9_.-]/g, "-").slice(0, 128),
};

/** Default image and port per database engine. */
export const DB_ENGINES: Record<DbEngine, { image: string; version: string; port: number; dataPath: string }> = {
	postgres: { image: "postgres", version: "16", port: 5432, dataPath: "/var/lib/postgresql/data" },
	mysql: { image: "mysql", version: "8.4", port: 3306, dataPath: "/var/lib/mysql" },
	redis: { image: "redis", version: "7", port: 6379, dataPath: "/data" },
};

/** The base image `service` and `static` apps run in when they name none. */
export const DEFAULT_BASE_IMAGE = "oven/bun:1-debian";
