import { z } from "zod";
import { HostingListen, HostingState, HostingTls } from "../protocol/hosting.ts";
import { HostingDoctorApplyResult, HostingDoctorReport } from "../protocol/hosting-doctor.ts";
import { RunnerCapabilities } from "../protocol/link.ts";
import { RUNNER_NAME_PATTERN } from "../slug.ts";
import { SealedSecret } from "./vault.ts";

export const RunnerKind = z.enum(["official", "official-pro", "org", "personal"]);
export type RunnerKind = z.infer<typeof RunnerKind>;

export const RunnerDeviceChange = z
	.object({ id: z.string(), hostname: z.string(), os: z.string(), arch: z.string(), ip: z.string().nullable(), firstSeenAt: z.string(), lastSeenAt: z.string(), waiting: z.boolean() })
	.meta({ id: "RunnerDeviceChange" });

export const RunnerDevice = z
	.object({
		/** `unpinned`: not pinned yet, or a runner too old to prove its machine. `pending`: another machine waits for an admin. */
		state: z.enum(["pinned", "unpinned", "pending"]),
		hostname: z.string().nullable(),
		os: z.string().nullable(),
		pinnedAt: z.string().nullable(),
		/** The machine waiting for a decision; `waiting` when it is connected right now. */
		change: RunnerDeviceChange.nullable(),
	})
	.meta({ id: "RunnerDevice" });
export type RunnerDevice = z.infer<typeof RunnerDevice>;

export const RunnerDirect = z
	.object({ url: z.string(), status: z.enum(["unverified", "ok", "unreachable"]), checkedAt: z.string().nullable(), error: z.string().nullable() })
	.meta({ id: "RunnerDirect" });

export const SetRunnerDirectBody = z.object({ url: z.string().trim().min(8).max(300) }).meta({ id: "SetRunnerDirectBody" });

export const DirectTicketBody = z
	.object({
		/**
		 * `logs` (local only): one app's log stream, backlog then live lines, for the project `project` and its app `app`.
		 * `preview` (local only): port `port` of the project `project`'s box, on the loopback listener.
		 */
		purpose: z.enum(["terminal", "file", "logs", "preview"]),
		/** `preview`: the port in the project's box. */
		port: z.number().int().min(1).max(65535).optional(),
		terminalId: z.string().optional(),
		container: z.string().optional(),
		/** `logs` and `preview`: the project (container id). */
		project: z.string().optional(),
		/** `logs`: the app, by repository slug and name. */
		app: z.object({ repo: z.string(), name: z.string() }).optional(),
		/** Local direct (Yard for desktop): a ticket for the runner's loopback listener on the caller's own computer. */
		local: z.boolean().optional(),
	})
	.meta({ id: "DirectTicketBody" });
export const DirectTicket = z
	.object({
		/** The runner's own address; null for a local ticket, whose address the desktop app knows. */
		url: z.string().nullable(),
		ticket: z.string(),
		expiresAt: z.string(),
		/** Local tickets: the runner's pinned device key (raw Ed25519, base64), to check `/.well-known/yard-runner` with before the ticket is sent. */
		deviceKey: z.string().optional(),
		/** `logs` tickets: the app instance the stream is for (`GET /logs?instance=`). */
		instanceId: z.string().optional(),
	})
	.meta({ id: "DirectTicket" });

/** The load gate's settings (`LoadPolicy` on the wire): percentages of the runner's machine. */
export const RunnerLoadSettings = z
	.object({
		cpuThreshold: z.number().int().min(10).max(100),
		memoryThreshold: z.number().int().min(10).max(100),
		hysteresis: z.number().int().min(0).max(50),
		maxQueueWaitMinutes: z.number().int().min(1).max(10_080).nullable(),
		autoPauseIdleBoxes: z.boolean(),
		busyIdleMinutes: z.number().int().min(1).max(1440),
	})
	.meta({ id: "RunnerLoadSettings" });
export type RunnerLoadSettings = z.infer<typeof RunnerLoadSettings>;

export const Runner = z
	.object({
		id: z.string(),
		name: z.string(),
		kind: RunnerKind,
		online: z.boolean(),
		capabilities: RunnerCapabilities.nullable(),
		version: z.string().nullable(),
		lastSeenAt: z.string().nullable(),
		workspaceCount: z.number().int(),
		createdAt: z.string(),
		/**
		 * Not set up yet: no machine has connected with its setup token. Its settings show the setup steps (and the
		 * token) again until one does. Always false for runners the caller does not manage.
		 */
		setupPending: z.boolean(),
		/** Device pinning; null for runners the caller does not manage (official runners in an org's list). */
		device: RunnerDevice.nullable(),
		/** Direct runner domain: where browsers can reach this runner without the relay; null when it has none (or the caller does not manage it). */
		direct: RunnerDirect.nullable(),
		/** A personal runner's owner; null for organization and official runners. */
		owner: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** The caller owns this (personal) runner. */
		mine: z.boolean(),
		/** Personal runners: others may edit (never own) the workspaces it hosts. Otherwise they can only view them. */
		othersCanEdit: z.boolean(),
		/** How many agent turns run at once before the next ones queue; null: the runner's own setting (4 unless the machine says otherwise). */
		agentConcurrency: z.number().int().nullable(),
		/** When new turns wait for the machine's load to come down. */
		load: RunnerLoadSettings,
		/** An update waits for the runner to be idle ("Update when idle"): it installs once nothing runs. */
		updatePending: z.boolean(),

		/** Hosting at a glance (the badge on the runner's row); the settings themselves are `…/hosting`. */
		hosting: z.object({
			enabled: z.boolean(),
			/** The domain apps get URLs under, once verified; null: none. */
			domain: z.string().nullable(),
			domainStatus: z.enum(["pending", "verified", "failed"]).nullable(),
			publicSubdomains: z.boolean(),
			edge: z.boolean(),
			/** False: a hosting-only runner that takes no workspaces. */
			acceptsWorkspaces: z.boolean(),
		}),
		/** When its token was last rotated (or first handed to a machine), and by whom; null for runners the caller does not manage, or never rotated. */
		token: z.object({ rotatedAt: z.string(), rotatedBy: z.object({ id: z.string(), name: z.string() }).nullable() }).nullable(),
		/** An open request to make this runner official (instance admins only see one); null when there is none or the caller may not see it. */
		promotion: z.object({ id: z.string(), state: z.literal("open"), requestedBy: z.object({ id: z.string(), name: z.string() }), createdAt: z.string() }).nullable(),
	})
	.meta({ id: "Runner" });
export type Runner = z.infer<typeof Runner>;

/** What a promoted runner's hosting becomes: kept as official hosting, turned off (apps stopped, data kept), or the public edge. */
export const RunnerPromotionHosting = z.enum(["keep", "off", "edge"]).meta({ id: "RunnerPromotionHosting" });
export type RunnerPromotionHosting = z.infer<typeof RunnerPromotionHosting>;

const PromotionDomains = z.array(z.string().trim().toLowerCase().min(1).max(253)).max(50);

/** An instance admin submits an org or personal runner to become official. */
export const SubmitRunnerPromotionBody = z
	.object({
		tier: z.enum(["standard", "pro"]).default("standard"),
		hosting: RunnerPromotionHosting.default("keep"),
		/** Domains of the runner that go back to its org (or owner) instead of becoming the instance's. */
		releaseDomains: PromotionDomains.default([]),
		note: z.string().trim().max(1000).nullable().optional(),
	})
	.meta({ id: "SubmitRunnerPromotionBody" });
export type SubmitRunnerPromotionBody = z.infer<typeof SubmitRunnerPromotionBody>;

/** Any instance admin confirms, the submitter included: what was asked, possibly changed. */
export const ConfirmRunnerPromotionBody = z
	.object({
		tier: z.enum(["standard", "pro"]),
		/** A new name, when the runner's clashes with an official runner's. */
		name: z.string().trim().toLowerCase().regex(RUNNER_NAME_PATTERN, "Use lowercase letters, numbers and dashes").optional(),
		hosting: RunnerPromotionHosting,
		releaseDomains: PromotionDomains,
	})
	.meta({ id: "ConfirmRunnerPromotionBody" });
export type ConfirmRunnerPromotionBody = z.infer<typeof ConfirmRunnerPromotionBody>;

/** What confirming a promotion changes, for the confirm dialog. */
export const RunnerPromotionPreview = z
	.object({
		/** Workspaces on the runner, by org. */
		orgs: z.array(z.object({ id: z.string(), name: z.string(), workspaces: z.number().int() })),
		workspaces: z.number().int(),
		/** App instances that run (or start) there now. */
		runningApps: z.number().int(),
		/** Every domain of its hosting, with its status. */
		domains: z.array(z.object({ domain: z.string(), status: z.enum(["pending", "verified", "failed"]) })),
		publishedPorts: z.number().int(),
		/** Names on the public edge of apps that run there. */
		edgeLabels: z.number().int(),
		/** An official runner already has this name. */
		nameTaken: z.boolean(),
		/** Another runner is the public edge (so `edge` is refused). */
		edgeTaken: z.boolean(),
	})
	.meta({ id: "RunnerPromotionPreview" });

export const RunnerPromotion = z
	.object({
		id: z.string(),
		runner: z.object({ id: z.string(), name: z.string(), online: z.boolean(), hostingEnabled: z.boolean() }),
		from: z.object({ scope: z.enum(["org", "personal"]), org: z.object({ id: z.string(), name: z.string() }).nullable(), owner: z.object({ id: z.string(), name: z.string() }).nullable() }),
		requestedBy: z.object({ id: z.string(), name: z.string() }),
		tier: z.enum(["standard", "pro"]),
		hosting: RunnerPromotionHosting,
		releaseDomains: z.array(z.string()),
		note: z.string().nullable(),
		createdAt: z.string(),
		preview: RunnerPromotionPreview,
	})
	.meta({ id: "RunnerPromotion" });
export type RunnerPromotion = z.infer<typeof RunnerPromotion>;

/** What a confirm did, for the toast and the notice. */
export const RunnerPromotionResult = z
	.object({ runner: z.object({ id: z.string(), name: z.string(), tier: z.enum(["standard", "pro"]) }), hosting: RunnerPromotionHosting, stoppedApps: z.number().int(), releasedDomains: z.array(z.string()), keptDomains: z.array(z.string()) })
	.meta({ id: "RunnerPromotionResult" });
export type RunnerPromotionResult = z.infer<typeof RunnerPromotionResult>;

export const CreateRunnerBody = z
	.object({
		name: z
			.string()
			.trim()
			.toLowerCase()
			.regex(RUNNER_NAME_PATTERN, "Use lowercase letters, numbers and dashes"),
	})
	.meta({ id: "CreateRunnerBody" });

/** Agent turns a runner runs at once: a number, or null for the runner's own setting. */
export const RunnerAgentConcurrency = z.number().int().min(1).max(64).nullable();

/** Changes to the load gate; what is left out stays as it is. */
export const RunnerLoadPatch = RunnerLoadSettings.partial().meta({ id: "RunnerLoadPatch" });

export const UpdateRunnerBody = z.object({ agentConcurrency: RunnerAgentConcurrency.optional(), load: RunnerLoadPatch.optional() }).meta({ id: "UpdateRunnerBody" });

export const UpdatePersonalRunnerBody = z.object({ othersCanEdit: z.boolean().optional(), agentConcurrency: RunnerAgentConcurrency.optional(), load: RunnerLoadPatch.optional() }).meta({ id: "UpdatePersonalRunnerBody" });

/** One turn on a runner, as its queue view lists it. */
export const RunnerQueueEntry = z
	.object({
		/** Null for a project that failed while it was being created (before it had a turn). */
		chatId: z.string().nullable(),
		workspace: z.object({ id: z.string(), name: z.string() }),
		/** The project, or null for the workspace chat. */
		container: z.object({ id: z.string(), slug: z.string(), title: z.string() }).nullable(),
		owner: z.object({ id: z.string(), name: z.string() }).nullable(),
		state: z.enum(["running", "queued", "held", "failed"]),
		/** Queued: why, and its place in the runner's queue. */
		reason: z.enum(["concurrency", "load", "usage"]).nullable(),
		position: z.number().int().nullable(),
		mode: z.enum(["chat", "spec-draft", "implement"]).nullable(),
		/** Failed: what went wrong. */
		error: z.string().nullable(),
		since: z.string().nullable(),
	})
	.meta({ id: "RunnerQueueEntry" });
export type RunnerQueueEntry = z.infer<typeof RunnerQueueEntry>;

export const RunnerQueue = z
	.object({
		/** The machine as the runner last said: null while it is offline or too old to say. */
		host: z
			.object({
				state: z.enum(["ok", "pressured", "critical"]),
				cpuPercent: z.number().nullable(),
				memPercent: z.number().nullable(),
				queueLength: z.number().int(),
				runningTurns: z.number().int(),
				/** The disk the workspaces' homes are on; null when the runner is too old to say. */
				diskUsedBytes: z.number().nullable(),
				diskTotalBytes: z.number().nullable(),
			})
			.nullable(),
		/** Apps hosted on the runner now (starting, running or asleep), also while it is offline. */
		hostedApps: z.number().int(),
		/** Every turn on the runner by state, also those whose entries the caller may not see. */
		counts: z.object({ running: z.number().int(), queued: z.number().int(), held: z.number().int(), failed: z.number().int() }),
		/** What the caller may see: everything for whoever manages the runner, only their own turns for other members. */
		entries: z.array(RunnerQueueEntry),
	})
	.meta({ id: "RunnerQueue" });
export type RunnerQueue = z.infer<typeof RunnerQueue>;

/** What "Retry all failed" queued again. */
export const RetryFailedBody = z.object({ workspaceId: z.string().optional() }).meta({ id: "RetryFailedBody" });
export const RetryFailedResult = z.object({ chats: z.number().int(), projects: z.number().int() }).meta({ id: "RetryFailedResult" });

export const CreatedRunner = z
	.object({
		runner: Runner,
		/**
		 * The setup token (`yrs_…`): it connects the machine once, which then gets its own runner token over the link and
		 * the setup token stops working. Until then the runner's settings can show it again. After a rotation the runner
		 * took over its link, the new runner token itself (shown only then).
		 */
		token: z.string(),
		/** Ready-to-paste enrolment command for a machine that already has the runner. */
		command: z.string(),
		/** One line that downloads the runner and starts it: macOS / Linux (`curl … | sh`) and Windows (PowerShell). */
		installCommand: z.string(),
		installCommandWindows: z.string(),
		/** Running it as a container instead: the compose file (also served at `url`) and the two variables it needs. */
		compose: z.object({ url: z.string(), file: z.string(), env: z.string() }),
	})
	.meta({ id: "CreatedRunner" });

/** A new token for an existing runner. Like a new runner's, it is shown once; the old one stops working. */
export const RotatedRunnerToken = CreatedRunner.extend({
	/** The runner was online, saved the new token and stays connected: nothing to do on the machine. */
	delivered: z.boolean(),
	/** The runner reads its token from RUNNER_TOKEN (a compose deployment): it keeps working, but the variable should be updated when convenient. */
	fromEnv: z.boolean(),
}).meta({ id: "RotatedRunnerToken" });

/** The runner installed `to` and is restarting into it; it is offline for a moment. */
/**
 * Something running on a runner that an update would stop, as the caller may see it: an agent turn (with its chat),
 * a terminal (`cli`), work left running in the background, a screenshot, or files being exported. `since`: when it began.
 */
export const RunnerBusyItem = z
	.object({
		kind: z.enum(["turn", "cli", "background", "screenshot", "export"]),
		workspace: z.object({ id: z.string(), name: z.string(), slug: z.string() }).nullable(),
		project: z.object({ id: z.string(), slug: z.string(), title: z.string() }).nullable(),
		chatId: z.string().nullable(),
		since: z.string(),
	})
	.meta({ id: "RunnerBusyItem" });
export type RunnerBusyItem = z.infer<typeof RunnerBusyItem>;
/**
 * What a runner is busy with: what the caller may see, and how many other things (in workspaces they cannot see).
 * `listed`: the runner could say (an older one cannot, so an empty `work` says nothing). `whenIdle`: it can wait for
 * its work to end before it updates (every supported runner can). `version`: the build it runs.
 */
export const RunnerBusy = z
	.object({ work: z.array(RunnerBusyItem), hidden: z.number().int(), listed: z.boolean(), whenIdle: z.boolean(), version: z.string().nullable() })
	.meta({ id: "RunnerBusy" });
export type RunnerBusy = z.infer<typeof RunnerBusy>;
/**
 * `force`: update even while something runs. It stops; agent turns carry on by themselves once the runner is back.
 * `whenIdle`: while something runs, the runner waits and installs the update once nothing does.
 */
export const UpdateRunnerNowBody = z.object({ force: z.boolean().default(false), whenIdle: z.boolean().default(false) }).meta({ id: "UpdateRunnerNowBody" });

export const RunnerUpdateStarted = z.object({ from: z.string(), to: z.string(), restart: z.enum(["service", "container", "self"]) }).meta({ id: "RunnerUpdateStarted" });
/** The runner is busy and installs the update once its last work ends ("Update when idle"). */
export const RunnerUpdatePending = z.object({ pending: z.literal(true) }).meta({ id: "RunnerUpdatePending" });
/** What asking for an update answers: it started, or (with `whenIdle`, while busy) it waits for the runner to be idle. */
export const RestartRunnerBody = z.object({ force: z.boolean().default(false) }).meta({ id: "RestartRunnerBody" });
export const RunnerRestartResult = z.object({ restart: z.enum(["service", "container", "self"]) }).meta({ id: "RunnerRestartResult" });
export const RunnerUpdateResult = z.union([RunnerUpdateStarted, RunnerUpdatePending]).meta({ id: "RunnerUpdateResult" });

export const RunnerReleaseFile = z
	.object({
		name: z.string(),
		os: z.enum(["linux", "darwin", "windows"]),
		arch: z.enum(["x64", "arm64"]),
		size: z.number().int(),
		sha256: z.string(),
		/** The release pipeline's Ed25519 signature of this file (`release-signing.ts`); absent on unsigned builds. */
		signature: z.string().optional(),
		url: z.string(),
	})
	.meta({ id: "RunnerReleaseFile" });
export type RunnerReleaseFile = z.infer<typeof RunnerReleaseFile>;

export const RunnerReleases = z
	.object({
		/** The newest build, or null when this API serves none. */
		latest: z
			.object({
				version: z.string(),
				builtAt: z.string(),
				files: z.array(RunnerReleaseFile),
			})
			.nullable(),
		/** The public install scripts, which download `latest`. */
		installScript: z.object({ sh: z.string(), ps1: z.string() }),
		/** The runner as a container, for hosts that deploy a compose file. */
		composeFile: z.string(),
		/** The version of that compose file. A runner deployed from an older one (`capabilities.composeFile`) is told to redeploy it. */
		composeVersion: z.number().int(),
		/** Yard for desktop's installers, by system (DESKTOP_DOWNLOAD_URL); null when this instance publishes none. */
		desktop: z
			.object({ macArm: z.string(), macIntel: z.string(), windows: z.string(), linux: z.string() })
			.nullable()
			.optional(),
	})
	.meta({ id: "RunnerReleases" });
export type RunnerReleases = z.infer<typeof RunnerReleases>;

export const StorageKind = z.enum(["managed", "r2", "s3", "gcs"]);
export type StorageKind = z.infer<typeof StorageKind>;

export const OrgStorage = z
	.object({
		kind: StorageKind,
		endpoint: z.string().nullable(),
		region: z.string().nullable(),
		bucket: z.string().nullable(),
		accessKeyId: z.string().nullable(),
		/** Never returned; only whether one is stored. */
		hasSecret: z.boolean(),
		/** Whether uploads can work right now (own bucket configured, or a platform bucket exists). */
		usable: z.boolean(),
	})
	.meta({ id: "OrgStorage" });
export type OrgStorage = z.infer<typeof OrgStorage>;

export const UpdateOrgStorageBody = z
	.object({
		kind: StorageKind,
		endpoint: z.string().trim().url().max(300).optional(),
		region: z.string().trim().max(60).optional(),
		bucket: z.string().trim().min(3).max(63).optional(),
		accessKeyId: z.string().trim().max(200).optional(),
		/** Omit to keep the stored secret. From a client older than the vault. */
		secretAccessKey: z.string().max(400).optional(),
		/** The secret key sealed in the browser to the org vault (decision 22). */
		sealedSecretAccessKey: SealedSecret.optional(),
	})
	.meta({ id: "UpdateOrgStorageBody" });

export const StorageTestResult = z.object({ ok: z.boolean(), step: z.string().nullable(), detail: z.string().nullable() }).meta({ id: "StorageTestResult" });

/** A DNS record to create for a hosting domain. `value` null: this server's own address (an A/AAAA or a CNAME to it). */
export const DnsRecord = z
	.object({ type: z.enum(["TXT", "A", "CNAME"]), name: z.string(), value: z.string().nullable(), purpose: z.string() })
	.meta({ id: "DnsRecord" });
export type DnsRecord = z.infer<typeof DnsRecord>;

/** A runner's hosting domain and whether Yard has seen its TXT record (docs/hosting.md, Domains). */
export const HostingDomainStatus = z
	.object({
		domain: z.string(),
		status: z.enum(["pending", "verified", "failed"]),
		method: z.enum(["txt", "admin", "migrated"]).nullable(),
		verifiedAt: z.string().nullable(),
		lastCheckedAt: z.string().nullable(),
		lastError: z.string().nullable(),
		/** A verified domain whose record went away serves until then. */
		graceUntil: z.string().nullable(),
		/** What to create at the DNS provider: the TXT record with this runner's token, and the names that point at the server. */
		records: z.array(DnsRecord),
	})
	.meta({ id: "HostingDomainStatus" });
export type HostingDomainStatus = z.infer<typeof HostingDomainStatus>;

/** A runner's hosting settings, its domain's status and its live state. */
export const RunnerHosting = z
	.object({
		enabled: z.boolean(),
		/** The runner speaks hosting (protocol 3); an older one must be updated first. Null while it has never connected. */
		supported: z.boolean().nullable(),
		domain: HostingDomainStatus.nullable(),
		/** Every domain of this runner, the default (`domain`) first, then the newest: apps can be served under each verified one. */
		domains: z.array(HostingDomainStatus),
		tls: HostingTls,
		maxApps: z.number().int().nullable(),
		/** Official hosting: how many app instances one organization may run here; null: no cap per organization. */
		maxAppsPerOrg: z.number().int().nullable(),
		/** Where the proxy listens, as set in Yard; null: the runner's own (`state.listen` says what it uses). */
		listen: z.string().nullable(),
		publicSubdomains: z.boolean(),
		publicMode: z.enum(["proxy", "tunnel"]),
		publicOrigin: z.string().nullable(),
		/** Proxy mode: whether the origin answered as this runner. */
		publicOriginStatus: z.enum(["unverified", "ok", "unreachable"]).nullable(),
		publicOriginError: z.string().nullable(),
		acceptsWorkspaces: z.boolean(),
		/** This runner is the public edge (official runners only). */
		edge: z.boolean(),
		/** The public edge's domain while an edge is online, else null: free subdomains are offered only then. */
		edgeDomain: z.string().nullable(),
		/** What the runner reported last (`hosting.state`); null while it is offline or has not said. */
		state: HostingState.nullable(),
	})
	.meta({ id: "RunnerHosting" });
export type RunnerHosting = z.infer<typeof RunnerHosting>;

/** The config to paste into the proxy in front of a runner, generated from its saved settings and reported state. */
export const RunnerProxyConfig = z
	.object({
		flavor: z.enum(["traefik", "nginx", "caddy"]),
		/** The text to paste; empty while `error` says what is missing. */
		text: z.string(),
		/** Where the file goes (Coolify's dynamic directory for Traefik). */
		path: z.string().nullable(),
		/** The address the other proxy sends traffic to, and the verified domains the config covers. */
		upstream: z.string().nullable(),
		domains: z.array(z.string()),
		/** The runner's Docker bridge address, offered when the other proxy is itself a container. */
		bridgeUpstream: z.string().nullable(),
		/** Wildcard certificates need DNS-01 on the other proxy; true while the TLS mode is HTTP-01. */
		needsDns01: z.boolean(),
		error: z.string().nullable(),
	})
	.meta({ id: "RunnerProxyConfig" });
export type RunnerProxyConfig = z.infer<typeof RunnerProxyConfig>;

/** What "Test route" found: whether a sample host under the verified domain reaches the runner through the proxy in front of it. */
export const RunnerRouteCheck = z
	.object({
		ok: z.boolean(),
		/** `dns`, `unreachable`, `certificate`, `no-router`, `upstream`, `wrong-target`, `private` (not testable from here), `no-domain`, or `ok`. */
		cause: z.string(),
		host: z.string().nullable(),
		message: z.string(),
		fix: z.string().nullable(),
	})
	.meta({ id: "RunnerRouteCheck" });
export type RunnerRouteCheck = z.infer<typeof RunnerRouteCheck>;

export const RunnerHostingBody = z
	.object({
		enabled: z.boolean(),
		/** Null clears it. A new domain starts pending until its TXT record is seen. */
		domain: z.string().trim().toLowerCase().max(253).nullable().optional(),
		tls: HostingTls.default("off"),
		maxApps: z.number().int().min(1).max(1000).nullable().optional(),
		/** Official runners only: how many app instances one organization may run on it; null: no cap. Left out: unchanged. */
		maxAppsPerOrg: z.number().int().min(1).max(1000).nullable().optional(),
		/** Where the proxy listens, `host:port`; null: the runner's own. Left out: unchanged. */
		listen: HostingListen.nullable().optional(),
		publicSubdomains: z.boolean().default(false),
		publicMode: z.enum(["proxy", "tunnel"]).default("tunnel"),
		/** Proxy mode: where the edge reaches this runner, `host:port` or `https://host:port`. */
		publicOrigin: z.string().trim().max(300).nullable().optional(),
		acceptsWorkspaces: z.boolean().default(true),
	})
	.meta({ id: "RunnerHostingBody" });
export type RunnerHostingBody = z.infer<typeof RunnerHostingBody>;

/** Another domain for a runner's hosting; it starts pending until its TXT record is seen. */
export const RunnerHostingDomainBody = z.object({ domain: z.string().trim().toLowerCase().min(1).max(253) }).meta({ id: "RunnerHostingDomainBody" });

export const RunnerEdgeBody = z.object({ edge: z.boolean() }).meta({ id: "RunnerEdgeBody" });

/** The hosting doctor (docs/public/install/behind-proxy.md): the runner's own read-only report, and the result of applying its proposal. */
export const RunnerHostingDoctor = HostingDoctorReport;
export type RunnerHostingDoctor = HostingDoctorReport;
export const RunnerHostingDoctorApplyBody = z.object({ proposalId: z.string().min(1).max(80) }).meta({ id: "RunnerHostingDoctorApplyBody" });
export type RunnerHostingDoctorApplyBody = z.infer<typeof RunnerHostingDoctorApplyBody>;
export const RunnerHostingDoctorApply = HostingDoctorApplyResult;
export type RunnerHostingDoctorApply = HostingDoctorApplyResult;
