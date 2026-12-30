/**
 * Hosting: a runner feature that runs a project's apps behind its own proxy
 * (docs/hosting.md). Everything here travels on the runner link: the API calls
 * `hostingMethods` (start, stop, logs, the data browser, the settings and the
 * edge's labels), the runner calls `hostingApiMethods` (a visitor's ticket, a
 * tunnel ticket, a tunnel's labels), and emits `hostingEvents` (state changes,
 * log lines, the proxy's state, the edge's byte counts). `methods.ts` merges
 * them into the runner link's tables.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { SealedValue } from "./vault.ts";

/**
 * `compose` is planned (docs/hosting.md) but not built: an app of that kind is refused when it is saved.
 * `database` runs an engine's official image with a named volume.
 */
export const AppKind = z.enum(["service", "static", "dockerfile", "database"]);
export type AppKind = z.infer<typeof AppKind>;

export const DbEngine = z.enum(["postgres", "mysql", "redis"]);
export type DbEngine = z.infer<typeof DbEngine>;

/** A name used in host names and Docker names: lower case, digits, dashes. */
export const AppName = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, "lower-case letters, digits and dashes, up to 32");

/**
 * An app another one depends on or links to: `<name>` in the same repository, or `<repo>/<name>` in another
 * repository of the workspace (its slug, as `yard app list` shows it).
 */
export const AppRef = z.string().regex(/^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/)?[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, "an app name, or <repo>/<app> for an app of another repository");
export type AppRef = z.infer<typeof AppRef>;

/** Splits an `AppRef` into its repository slug (null: the same repository) and app name. */
export function parseAppRef(ref: string): { repo: string | null; name: string } {
	const at = ref.lastIndexOf("/");
	return at < 0 ? { repo: null, name: ref } : { repo: ref.slice(0, at), name: ref.slice(at + 1) };
}

/** A path inside the repository: relative, no `..`, no leading slash. */
const RepoPath = z
	.string()
	.max(300)
	.regex(/^[A-Za-z0-9._@+\-/ ]+$/, "a plain relative path")
	.refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), "a path inside the repository");

const Command = z.string().max(4000);

/** Schemes a device link never uses: they run code or read files where the link is opened. */
const UNSAFE_SCHEMES = new Set(["javascript", "data", "file", "vbscript", "blob", "about", "filesystem"]);

/**
 * Whether a device link's URL (as written, or filled in) is one a phone may be handed: `https`, `exp`, `exps` or an
 * app's own scheme (`myapp://…`), or one that starts with another app's URL (`{{app.metro.url}}…`). Never `javascript:`,
 * `data:` or `file:`, and never a secret.
 */
export function deviceLinkProblem(url: string): string | null {
	if (/\{\{\s*secret:/.test(url)) return "a device link cannot hold a secret: anyone who sees the code can read it";
	if (/^\{\{\s*app\./.test(url)) return null;
	const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
	if (!scheme) return "a device link starts with its scheme, such as exp+myapp:// or https://";
	if (UNSAFE_SCHEMES.has(scheme)) return `${scheme}: links are not allowed`;
	return null;
}

/**
 * A link a phone opens to load the app, shown as a QR code on the app's row: an Expo development build's
 * `exp+<scheme>://expo-development-client/?url={{app.metro.url|urlencode}}`, say. Filled in like `env`.
 */
export const DeviceLink = z.object({
	label: z.string().trim().min(1).max(60),
	url: z
		.string()
		.trim()
		.min(1)
		.max(2000)
		.superRefine((url, ctx) => {
			const problem = deviceLinkProblem(url);
			if (problem) ctx.addIssue({ code: "custom", message: problem });
		}),
});
export type DeviceLink = z.infer<typeof DeviceLink>;

export const AppPort = z.object({
	/** Part of the host name when the app has several public ports: `<app>-<name>-<project>-<repo>`. */
	name: AppName.default("web"),
	port: z.number().int().min(1).max(65535),
	protocol: z.enum(["http", "ws", "tcp"]).default("http"),
	/** Gets a hosted URL. `tcp` ports are reachable by sibling apps only. */
	public: z.boolean().default(true),
	/**
	 * Who may open the URL: `team` needs a Yard sign-in with access to the project, `public` is anyone, `link` is anyone
	 * with the link, at an unguessable address (`<app>-<10 random characters>`) a phone can open. Defaults to the app's.
	 */
	visibility: z.enum(["team", "public", "link"]).optional(),
	/**
	 * Same-origin paths: requests to `<this host><path>/…` go to a sibling app of the project (with the path
	 * stripped), behind this host's own sign-in, so browser code calls it without CORS or a second cookie.
	 */
	forward: z.array(z.object({ path: z.string().max(100).regex(/^\/[A-Za-z0-9._~\-/]*[A-Za-z0-9._~-]$/, "a path such as /api"), app: AppName, port: AppName.optional() })).max(8).optional(),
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
 * (`app_config.spec`), and, with the names below, what a hosting runner is sent.
 */
export const AppSpec = z.object({
	kind: AppKind,
	/** Directory inside the repository, when the app is not at its root. */
	workdir: RepoPath.nullable().default(null),
	setup: Command.nullable().default(null),
	build: Command.nullable().default(null),
	start: Command.nullable().default(null),
	/**
	 * `service` / `dockerfile`: run once before each start (migrations), in the app's image on the project network with
	 * its full env, after the apps it depends on are running. A non-zero exit fails the start.
	 */
	release: Command.nullable().default(null),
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
	/** Apps started first, and waited for: `<name>` of the same repository, `<repo>/<name>` of another. */
	dependsOn: z.array(AppRef).max(16).default([]),
	/** A `database` app of the same repository, and the variable its URL goes into. */
	databases: z.array(z.object({ app: AppName, env: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/) })).max(8).default([]),
	healthcheck: AppHealthcheck.nullable().default(null),
	/** Named volumes kept across restarts and deleted by Reset. */
	volumes: z.array(z.object({ name: AppName, path: z.string().max(300).regex(/^\//) })).max(8).default([]),
	visibility: z.enum(["team", "public", "link"]).default("team"),
	/** Links a phone opens (a development build's deep link), shown as QR codes once the app and the apps they name run. */
	deviceLinks: z.array(DeviceLink).max(4).default([]),
	/** Hides an app inherited from a higher layer. */
	disabled: z.boolean().default(false),
});
export type AppSpec = z.infer<typeof AppSpec>;
export type AppSpecInput = z.input<typeof AppSpec>;

/**
 * A secret an app needs, proposed with it (docs/hosting.md, Generated with AI). Nothing here is a value: with
 * `generate` the API makes one when the proposal is saved (random bytes, encoded, after `prefix`), without it the
 * person types it afterwards and the app shows it as "needs a value" until then.
 */
export const AppSecretProposal = z
	.object({
		name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "letters, digits and _"),
		generate: z
			.object({
				bytes: z.number().int().min(16).max(64).default(32),
				encoding: z.enum(["base64", "hex", "base64url"]).default("base64"),
				/** Goes before the encoded bytes, for formats such as `k1:<key>`. */
				prefix: z.string().max(40).regex(/^[A-Za-z0-9_.:\-]*$/, "letters, digits and _ . : -").optional(),
			})
			.optional(),
		/** One line on what it is for, shown on the card. */
		why: z.string().max(300).optional(),
	})
	.meta({ id: "AppSecretProposal" });
export type AppSecretProposal = z.infer<typeof AppSecretProposal>;

/** What a hosting runner gets: the spec with the names that place it. */
export const HostedAppSpec = AppSpec.extend({
	/** The container (project) whose worktree is hosted, or the workspace's id for an app of the workspace itself; and which of its repositories. */
	containerId: z.string(),
	repo: z.string(),
	name: AppName,
});
export type HostedAppSpec = z.infer<typeof HostedAppSpec>;

export const HostedInstanceState = z.enum(["pending", "fetching", "building", "starting", "running", "sleeping", "stopped", "error"]);
export type HostedInstanceState = z.infer<typeof HostedInstanceState>;

/**
 * A database's credentials, sent with each start and never stored on the runner. Generated once on a runner and sealed
 * to the org vault (`vault.generateDbCredentials`, decision 22); from before the vault, generated by the API.
 */
export const DbCredentials = z.object({ user: z.string().max(63), password: z.string().max(200), database: z.string().max(63) });
export type DbCredentials = z.infer<typeof DbCredentials>;

/**
 * A secret's place in an app's env: `{{sealed:<key>}}` is the value of `sealed[key]` once the runner opened it, and
 * `{{sealed:<key>#password}}` the URL-encoded `password` of sealed database credentials (a database URL). The API
 * renders the env around these tokens; only the runner fills them in.
 */
export const sealedToken = (key: string, field?: "password") => `{{sealed:${key}${field ? `#${field}` : ""}}}`;
const SEALED_TOKEN = /\{\{sealed:([A-Za-z0-9_:.-]{1,200})(?:#(password))?\}\}/g;

export const isSealedToken = (value: string): boolean => /^\{\{sealed:[A-Za-z0-9_:.-]{1,200}(#password)?\}\}$/.test(value);

/** Fills the sealed tokens of a value with what `opened` holds (by key). Throws on a key it does not hold. */
export function fillSealed(value: string, opened: Map<string, string>): string {
	return value.replace(SEALED_TOKEN, (_all, key: string, field?: string) => {
		const v = opened.get(key);
		if (v === undefined) throw new Error(`no sealed value ${key}`);
		if (!field) return v;
		return encodeURIComponent((JSON.parse(v) as DbCredentials).password);
	});
}

/** Replaces sealed tokens with a mask (what people and agents see of an env). */
export const maskSealed = (value: string): string => value.replace(SEALED_TOKEN, "•••");

/**
 * A request to (re)start an app. The source is a tarball the workspace's runner packed: fetched through a signed URL,
 * or `local:<sha>` when the app runs on that same runner and the archive is already in its hosting directory.
 */
export const HostedAppRequest = z.object({
	instanceId: z.string(),
	app: HostedAppSpec,
	/** The project's Docker network: apps reach each other by name on it. */
	network: z.string().regex(/^[a-z0-9_.-]{1,64}$/),
	/**
	 * Hosts per public port: under the runner's own verified domain, and (`edge: true`) a free name on the public edge,
	 * which arrives through the tunnel or, in proxy mode, only with a valid edge signature.
	 */
	hosts: z.array(z.object({ port: AppName, host: z.string().max(253), visibility: z.enum(["team", "public"]), edge: z.boolean().default(false) })),
	/** `ports[].forward`, resolved by the API: the sibling's address on the project network. */
	forwards: z.array(z.object({ port: AppName, path: z.string().max(100), url: z.string().max(300) })).default([]),
	/** The env the app runs with, resolved by the API; `secret` names are redacted from logs. Secrets are `sealedToken`s. */
	env: z.record(z.string(), z.string()),
	/** The sealed values `env`'s tokens name (decision 22): the runner opens them. Only sent to runners with `capabilities.vault`. */
	sealed: z.record(z.string(), SealedValue).default({}),
	secretNames: z.array(z.string()).default([]),
	/**
	 * The instances of this owner's apps that this one depends on (`dependsOn`, `databases`): the runner waits until each
	 * runs before the release step and the start, and fails the start when one fails. Runners without `capabilities.hosting.release` ignore it.
	 */
	after: z.array(z.object({ instanceId: z.string(), name: z.string().max(200) })).max(32).default([]),
	/** No source for a `database` app. */
	source: z.object({ url: z.string(), sha: z.string() }).nullable(),
	/** The volume names this instance mounts (`yard-vol-…`), decided by the API so Reset can name them. */
	volumes: z.array(z.object({ volume: z.string().regex(/^[a-z0-9_.-]{1,128}$/), path: z.string() })).default([]),
	db: DbCredentials.nullable().default(null),
	/** This database's own credentials, sealed (JSON of `DbCredentials`); then `db` is null. */
	sealedDb: SealedValue.nullable().default(null),
	/**
	 * Lines the API wants at the top of this start's log (`system`), such as which env values are missing. Runners
	 * before 0.26 do not read it.
	 */
	notices: z.array(z.string().max(2000)).max(10).default([]),
});
export type HostedAppRequest = z.infer<typeof HostedAppRequest>;

export const AppLogLine = z.object({
	seq: z.number().int(),
	t: z.number(),
	/** `build` lines come from fetching and building, `run` from the app itself, `system` from the runner's hosting. */
	stream: z.enum(["build", "run", "system"]),
	text: z.string(),
});
export type AppLogLine = z.infer<typeof AppLogLine>;

export const HostedInstanceStatus = z.object({
	instanceId: z.string(),
	state: HostedInstanceState,
	error: z.string().nullable(),
	sourceSha: z.string().nullable(),
});
export type HostedInstanceStatus = z.infer<typeof HostedInstanceStatus>;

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

/** The edge's rate limits (docs/hosting.md, Rate limits): instance settings, sent to the edge in `hosting.configure`. */
export const EdgeLimits = z
	.object({
		/** Requests per minute from one client address, across every label. */
		ipPerMinute: z.number().int().min(1).max(1_000_000).default(300),
		/** Requests per minute to one label. */
		labelPerMinute: z.number().int().min(1).max(10_000_000).default(1200),
		/** Streams open at once on one tunnel. */
		streamsPerTunnel: z.number().int().min(1).max(256).default(256),
		/** New tunnels per minute from one runner. */
		tunnelsPerMinute: z.number().int().min(1).max(1000).default(10),
		/** Bytes per calendar month (UTC) through the edge for one org's names. */
		orgMonthlyBytes: z.number().int().min(0).default(10 * 1024 ** 3),
		/** Public names one org may hold at once. */
		orgLabels: z.number().int().min(0).max(10_000).default(10),
		/** A request body larger than this is refused (413). */
		maxBodyBytes: z.number().int().min(1024).max(1024 ** 3).default(50 * 1024 ** 2),
	})
	.meta({ id: "EdgeLimits" });
export type EdgeLimits = z.infer<typeof EdgeLimits>;
export const DEFAULT_EDGE_LIMITS: EdgeLimits = EdgeLimits.parse({});

export const HostingTls = z.enum(["off", "manual", "http01", "dns01"]);
export type HostingTls = z.infer<typeof HostingTls>;

/** Where a runner's proxy listens: `host:port` (an IPv4 address, `[IPv6]` or a name), such as `127.0.0.1:8443`. */
export const HostingListen = z
	.string()
	.trim()
	.max(300)
	.regex(/^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+):\d{1,5}$/, "Write it as host:port, such as 127.0.0.1:8443.")
	.refine((v) => {
		const port = Number(v.slice(v.lastIndexOf(":") + 1));
		return port >= 1 && port <= 65535;
	}, "The port must be between 1 and 65535.");

/** Where the listen address a runner uses came from: its environment, its config.json, Yard's setting, the default, or chosen by the runner itself (`auto`: another proxy holds :443). */
export const HostingListenFrom = z.enum(["env", "machine", "yard", "default", "auto"]);
export type HostingListenFrom = z.infer<typeof HostingListenFrom>;

/**
 * What the API tells a runner about its hosting: on welcome and after every change. The database is the source of
 * truth; the runner keeps only its machine-local parts (listen address, certificate files, ACME email, DNS token).
 */
export const HostingSettings = z.object({
	enabled: z.boolean(),
	/** The verified domain apps are served under (or one inside its grace period); null: none. */
	domain: z.string().max(253).nullable(),
	/** Every verified domain of this runner, the default (`domain`) first: an app's host may be under any of them. */
	domains: z.array(z.string().max(253)).max(50).default([]),
	tls: HostingTls,
	maxApps: z.number().int().min(1).max(1000).nullable(),
	/**
	 * Where the proxy listens, as set in Yard; null: the runner's own. `RUNNER_HOSTING_LISTEN` or the machine's
	 * config.json win over it. Runners before 0.29 do not read it.
	 */
	listen: HostingListen.nullable().default(null),
	/** Where visitors of `team` apps sign in. */
	webUrl: z.string().max(300),
	/** Free names on the public edge, and how the edge reaches this runner. Null: off. */
	public: z
		.object({
			/** `yrd.sh`: every edge host is `<label>.<edgeDomain>`. */
			edgeDomain: z.string().max(253),
			mode: z.enum(["proxy", "tunnel"]),
			/** Proxy mode: the HMAC key (base64) the edge signs forwarded requests with; anything else on an edge host is refused. */
			edgeKey: z.string().max(200).nullable(),
		})
		.nullable(),
	/** Set on the edge runner only: it forwards `*.<domain>` to customer runners and runs no apps. */
	edge: z.object({ domain: z.string().max(253), limits: EdgeLimits }).nullable(),
});
export type HostingSettings = z.infer<typeof HostingSettings>;

/** Whether `host` (no port) is an address only this machine or its private networks reach: loopback, RFC 1918, link-local, or a Docker bridge. */
export function isPrivateHost(host: string): boolean {
	const h = host.replace(/^\[|\]$/g, "").toLowerCase();
	if (h === "localhost" || h === "::1") return true;
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
	if (!m) return false;
	const [a, b] = [Number(m[1]), Number(m[2])];
	if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return false;
	return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** Why a runner runs behind another proxy, as detected: who holds the port, and where this runner listens for it. */
export const HostingBehindProxy = z.object({
	/** The container or process that holds :443 (or :80), as named by `docker ps` or `ss`. */
	owner: z.string().max(200),
	ownerKind: z.enum(["container", "process", "unknown"]),
	/** Where the other proxy sends traffic to: this runner's listen address. */
	upstream: z.string().max(300),
	/** The Docker bridge gateway address (`172.17.0.1:8443`) a containerised front proxy can reach, when there is one. */
	bridgeUpstream: z.string().max(300).nullish(),
	reason: z.string().max(400),
});
export type HostingBehindProxy = z.infer<typeof HostingBehindProxy>;

/** One thing wrong with hosting that has a concrete fix, as the apps screen and the doctor show it. */
export const HostingProblem = z.object({
	kind: z.enum(["name_conflict", "join_failed", "published_on_loopback", "proxy_missing"]),
	message: z.string().max(500),
	/** What to do about it, copyable (`docker network connect yard-net-… yard-proxy-…`). */
	fix: z.string().max(500),
	/** The project network a failed join was about. */
	network: z.string().max(100).nullish(),
});
export type HostingProblem = z.infer<typeof HostingProblem>;

/** The proxy a runner runs, for the doctor and the apps screen: `yard-proxy-<id>` and what it sits on. */
export const HostingProxyInfo = z.object({
	id: z.string().max(60),
	name: z.string().max(100),
	network: z.string().max(100),
	image: z.string().max(200),
	dataDir: z.string().max(500),
	/** A `yard-proxy` of an earlier version, started from this data directory, was taken over. */
	adoptedLegacy: z.boolean(),
});
export type HostingProxyInfo = z.infer<typeof HostingProxyInfo>;

/** How a runner's hosting is doing, as it reports in `hosting.state` (shown live on its settings). */
export const HostingState = z
	.object({
		enabled: z.boolean(),
		docker: z.boolean(),
		/** Why Docker does not answer (not on PATH, the socket's permissions, no daemon, a timeout); null when it does. Runners before 0.26 do not send it. */
		dockerReason: z.string().max(400).nullish(),
		/** The proxy container (`yard-proxy-<id>`). */
		proxy: z.enum(["off", "starting", "up", "down"]),
		/** Host ports the proxy is bound to. */
		ports: z.array(z.string().max(60)).max(8),
		certificate: z.enum(["none", "manual", "acme", "self-signed"]),
		/** Proxy mode: the certificate the edge must see at this runner's origin (the proxy's own, self-signed, PEM), and its sha256. */
		originCertificate: z.string().max(16_000).nullable(),
		fingerprint: z.string().max(100).nullable(),
		/** The tunnel to the edge (customer runners in tunnel mode). */
		tunnel: z.enum(["off", "connecting", "connected", "error"]),
		/** On the edge: tunnels open right now. */
		tunnels: z.number().int().min(0).nullable(),
		maxApps: z.number().int().min(0),
		lastError: z.string().max(1000).nullable(),
		/** The listen address in use, and where it came from. Runners before 0.29 do not send them. */
		listen: z.string().max(300).nullish(),
		listenFrom: HostingListenFrom.nullish(),
		/** Set while the listen address is taken: the next free loopback (or private) address, which the settings offer to apply. */
		listenSuggestion: z.string().max(300).nullish(),
		/** Set when the runner found another proxy on :443 (or :80) and runs behind it on its own. Runners before 0.40 do not send it. */
		behindProxy: HostingBehindProxy.nullish(),
		/** The proxy container, its network, image and data directory. Runners before 0.41 do not send it. */
		proxyInfo: HostingProxyInfo.nullish(),
		/** What is wrong and how to fix it: a name conflict, a network the proxy could not join, a loopback publish. */
		problems: z.array(HostingProblem).max(20).nullish(),
	})
	.meta({ id: "HostingState" });
export type HostingState = z.infer<typeof HostingState>;

/** One name on the edge and where it goes: a customer runner's tunnel, or its origin (proxy mode, pinned certificate). */
export const EdgeLabel = z.object({
	label: z.string().max(63),
	runnerId: z.string(),
	mode: z.enum(["proxy", "tunnel"]),
	/** Proxy mode. */
	origin: z.string().max(300).nullable().default(null),
	/** The origin's certificate (PEM) and its sha256: the edge trusts that one only. */
	certificate: z.string().max(16_000).nullable().default(null),
	fingerprint: z.string().max(100).nullable().default(null),
	key: z.string().max(200).nullable().default(null),
	/** The org went over its monthly bytes: the edge answers 429 until `until` (ms since the epoch). */
	blocked: z.object({ reason: z.literal("bandwidth"), until: z.number() }).nullable().default(null),
});
export type EdgeLabel = z.infer<typeof EdgeLabel>;

/**
 * A tunnel ticket's signed part. The API signs it (the same Ed25519 key as direct tickets), the customer runner
 * brings it to the edge in the WebSocket subprotocol, and the edge checks the signature and then asks the API once
 * (`tunnel.authorize`). Good for one minute.
 */
export const EdgeTicketPayload = z.object({
	tid: z.string(),
	kid: z.string(),
	aud: z.literal("edge"),
	/** The customer runner. */
	sub: z.string(),
	labels: z.array(z.string().max(63)).max(10_000),
	exp: z.number().int(),
});
export type EdgeTicketPayload = z.infer<typeof EdgeTicketPayload>;

/**
 * A port of a box on this runner, published at a host of its own (docs/previews.md, Publishing a port). The runner
 * routes the host to its own hosting server, which relays into the box as a preview does; `team` hosts go through
 * forward-auth, edge hosts come in through the edge.
 */
export const PublishedRoute = z.object({
	id: z.string(),
	workspaceId: z.string(),
	container: z.string(),
	port: z.number().int().min(1).max(65535),
	host: z.string().max(253),
	edge: z.boolean().default(false),
	visibility: z.enum(["team", "public"]),
	until: z.enum(["process", "box", "manual"]),
	/** The listening pid when it was published; with `until: process` the route goes when it stops listening. */
	pid: z.number().int().nullable(),
});
export type PublishedRoute = z.infer<typeof PublishedRoute>;

/** Why a runner dropped a published port by itself. */
export const UnpublishReason = z.enum(["process_ended", "box_stopped", "hosting_off"]);
export type UnpublishReason = z.infer<typeof UnpublishReason>;

const DbTarget = z.object({ instanceId: z.string(), engine: DbEngine, db: DbCredentials.nullable(), sealedDb: SealedValue.nullable().default(null) });
const Ok = z.object({ ok: z.literal(true) });

/** Methods the API calls on a runner with hosting. */
export const hostingMethods = {
	/** Turns hosting on, off or changes it; answers the state right after. */
	"hosting.configure": defineMethod(HostingSettings, HostingState),
	/** Edge runners: the labels and where each goes. `full` replaces every label, else these are added and `remove` dropped. */
	"edge.labels": defineMethod(z.object({ full: z.boolean().default(false), set: z.array(EdgeLabel).max(100_000).default([]), remove: z.array(z.string().max(63)).max(100_000).default([]) }), Ok),
	/** Fetches, builds (unless the source sha is the one already built) and starts. Answers once the work is under way. */
	"app.start": defineMethod(HostedAppRequest, HostedInstanceStatus),
	"app.restart": defineMethod(HostedAppRequest, HostedInstanceStatus.extend({ rebuilt: z.boolean() })),
	"app.stop": defineMethod(z.object({ instanceId: z.string() }), Ok),
	/** Removes the container, image and logs; and the volumes named, unless they are to be kept. */
	"app.reset": defineMethod(z.object({ instanceId: z.string(), volumes: z.array(z.string()), keepData: z.boolean() }), Ok),
	/** Removes the project's network once its apps are gone. */
	"app.network.remove": defineMethod(z.object({ network: z.string() }), Ok),
	"app.status": defineMethod(z.object({ instanceIds: z.array(z.string()) }), z.object({ instances: z.array(HostedInstanceStatus) })),
	/** The ring, or the last run's file when the ring is empty (after a runner restart). */
	/**
	 * `stream: "proxy"` (from 0.70.0, `capabilities.hosting.proxyLog`): the proxy's access lines for the app instead,
	 * one per request (method, path without its query, status, time), as `system` lines of their own numbering.
	 */
	"app.logs": defineMethod(
		z.object({ instanceId: z.string(), since: z.number().int().default(0), tail: z.number().int().min(1).max(2000).default(500), stream: z.enum(["app", "proxy"]).default("app") }),
		z.object({ lines: z.array(AppLogLine) }),
	),
	/** Do the paths an app needs exist in this source? Drives "Not on this branch". */
	"app.preflight": defineMethod(
		z.object({ source: z.object({ url: z.string(), sha: z.string() }), apps: z.array(z.object({ name: z.string(), paths: z.array(z.string()) })) }),
		z.object({ apps: z.array(z.object({ name: z.string(), missing: z.array(z.string()) })) }),
	),
	"app.db.tables": defineMethod(DbTarget, z.object({ tables: z.array(DbTable) })),
	"app.db.rows": defineMethod(DbTarget.extend({ table: z.string().max(200), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(500).default(50) }), DbRows),
	/** Read only: a transaction that cannot write, a row cap and a timeout. */
	"app.db.query": defineMethod(DbTarget.extend({ sql: z.string().min(1).max(20_000), limit: z.number().int().min(1).max(500).default(500) }), DbRows),
	/**
	 * Packs a volume (`tar.gz` of its files) and PUTs it to a signed URL: an app moving to another runner takes its saves
	 * along (from 0.70.0, `capabilities.hosting.volumes`). The app should be stopped first.
	 */
	"app.volume.export": defineMethod(z.object({ volume: z.string().regex(/^[a-z0-9_.-]{1,128}$/), url: z.string().url().max(8000) }), z.object({ ok: z.literal(true), bytes: z.number().int() })),
	/**
	 * Fills a volume from a `tar.gz` at a signed URL (what `app.volume.export` wrote, or a daily reset's seed). `replace`
	 * empties it first. Before the app starts.
	 */
	"app.volume.import": defineMethod(z.object({ volume: z.string().regex(/^[a-z0-9_.-]{1,128}$/), url: z.string().url().max(8000), replace: z.boolean().default(true) }), z.object({ ok: z.literal(true), bytes: z.number().int() })),
	/** Adds or replaces the route of a published port (from runner 0.39.0). */
	"preview.publish": defineMethod(PublishedRoute, Ok),
	"preview.unpublish": defineMethod(z.object({ id: z.string() }), Ok),
	/** Every published port this runner should serve, on welcome: the others are dropped. */
	"preview.published": defineMethod(z.object({ routes: z.array(PublishedRoute).max(10_000) }), Ok),
} as const;
export type HostingMethod = keyof typeof hostingMethods;

/** Methods a runner's hosting calls on the API. */
export const hostingApiMethods = {
	/** Is this visitor's ticket good for this host? Answers who it is for and until when. */
	"auth.check": defineMethod(z.object({ ticket: z.string().max(2048), host: z.string().max(253) }), z.object({ ok: z.boolean(), userId: z.string().nullable(), expiresAt: z.number().nullable() })),
	/** A customer runner in tunnel mode asks where the edge is and for a ticket to open its tunnel with. */
	"hosting.edgeTicket": defineMethod(z.object({}), z.object({ edgeUrl: z.string(), ticket: z.string().max(100_000) })),
	/** The edge checked a tunnel ticket's signature; may it open, and which labels may it serve right now? Once per ticket. */
	"tunnel.authorize": defineMethod(z.object({ ticket: z.string().max(100_000) }), z.object({ runnerId: z.string(), labels: z.array(z.string().max(63)) })),
} as const;
export type HostingApiMethod = keyof typeof hostingApiMethods;

/** Events a runner's hosting emits. */
export const hostingEvents = {
	"app.status": HostedInstanceStatus,
	"app.log": z.object({ instanceId: z.string(), lines: z.array(AppLogLine) }),
	"hosting.state": HostingState,
	/** The runner dropped a published port by itself: its process ended, its box stopped, or hosting went off. */
	"preview.unpublished": z.object({ id: z.string(), reason: UnpublishReason }),
	/** The edge, every minute: what each label moved since the last report. */
	"edge.usage": z.object({ labels: z.array(z.object({ label: z.string().max(63), bytes: z.number().int().min(0), requests: z.number().int().min(0) })).max(100_000) }),
} as const;
export type HostingEvent = keyof typeof hostingEvents;

/** The header the edge signs forwarded requests with in proxy mode: `<unix seconds>.<base64url HMAC-SHA256(key, "<t>\n<host>\n<method>\n<path>")>`. */
export const EDGE_SIGNATURE_HEADER = "x-yard-edge";
/** Where a customer runner opens its tunnel on the edge's own host (`edge.<edge domain>`). */
export const TUNNEL_PATH = "/__yard/tunnel";
/** The WebSocket subprotocol prefix a tunnel ticket travels in. */
export const TUNNEL_PROTOCOL = "yard-tunnel.";

/** Signs what the edge forwards to a customer origin; both sides compute it the same way. */
export async function edgeSignature(key: string, t: number, host: string, method: string, path: string): Promise<string> {
	const k = await crypto.subtle.importKey("raw", Buffer.from(key, "base64"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}\n${host.toLowerCase()}\n${method.toUpperCase()}\n${path}`));
	return `${t}.${Buffer.from(mac).toString("base64url")}`;
}

/** Names no edge label may be: the edge's own, and sign-in, admin and infrastructure words. */
export const RESERVED_EDGE_LABELS = new Set([
	"www", "api", "app", "apps", "admin", "administrator", "root", "edge", "yard", "yrd", "login", "logout", "signin", "signup", "sign-in", "sign-up", "auth", "oauth", "sso", "account", "accounts",
	"billing", "pay", "payment", "payments", "secure", "security", "support", "help", "status", "mail", "email", "smtp", "imap", "pop", "ftp", "ns", "ns1", "ns2", "dns", "mx", "cdn", "static", "assets",
	"docs", "blog", "dashboard", "console", "portal", "verify", "verification", "password", "reset", "wallet", "bank", "official", "staff", "internal", "test", "localhost", "tunnel",
]);
/** Brand names a phishing page would pick: no label may have one as any of its dash-separated parts. */
export const RESERVED_EDGE_BRANDS = new Set([
	"yard", "yrd", "google", "gmail", "microsoft", "outlook", "office365", "apple", "icloud", "github", "gitlab", "paypal", "stripe", "amazon", "aws", "facebook", "instagram", "whatsapp", "twitter",
	"linkedin", "netflix", "dropbox", "slack", "discord", "openai", "anthropic", "claude", "coinbase", "binance", "metamask",
]);

/** One DNS label: lower-case letters, digits and single dashes, 1–63, no dash at either end, not reserved. */
export function validEdgeLabel(label: string): boolean {
	if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) || label.includes("--")) return false;
	return !RESERVED_EDGE_LABELS.has(label) && !label.split("-").some((part) => RESERVED_EDGE_BRANDS.has(part));
}

/** The header and the path a ticket travels in to an app host (`/v1/hosted/auth/ticket`). */
export const HOSTED_TICKET_HEADER = "x-yard-ticket";
export const HOSTED_AUTH_PATH = "/__yard/auth";
export const HOSTED_COOKIE = "__yard_app";

/** Docker names the API and the hosting runner agree on. */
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
