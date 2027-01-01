/**
 * Runner link: one outbound WebSocket from each runner to the API
 * (`GET /ws/runner`, bearer token). JSON text frames. RPC is bidirectional;
 * long-lived output (terminals, agent turns, logins) flows over streams.
 */
import { z } from "zod";
import { RunnerControlState } from "./control.ts";

/**
 * 2: the hello names the runner's device, and the API checks it with a
 * challenge before `welcome` (runner device pinning). The API still accepts
 * 1 for one release, unpinned.
 * 3: hosting on the runner link (`hosting.ts`): the app methods, `hosting.configure` and its events. A runner that
 * says 2 has no hosting.
 * 4: sync v2 and layout v2 (`sync.ts`): `layout.*`, `sync.*`, the `sync.receive` stream and `sync.changed`. A runner
 * that says 3 is left to the bucket sync, and its homes stay on layout v1.
 */
export const LINK_PROTOCOL_VERSION = 4;
/** The oldest protocol the API still accepts. */
export const LINK_PROTOCOL_MIN = 1;

/**
 * The largest message the runner link carries, in bytes: the API's WebSocket server refuses anything larger
 * (`maxPayloadLength`) by closing the whole socket, which fails every call and stream of the runner. Both ends check
 * a frame against it before sending and fail that one call (`too_large`) instead. Bulk data (file reads and writes)
 * goes as a stream of small chunks (`fs.readStream`, `fs.writeStream`), never as one frame.
 */
export const LINK_MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** Whether a serialized frame fits `LINK_MAX_FRAME_BYTES`. Cheap for small frames: a UTF-8 byte is at most 3 per UTF-16 unit. */
export function fitsLinkFrame(text: string): boolean {
	if (text.length * 3 <= LINK_MAX_FRAME_BYTES) return true;
	if (text.length > LINK_MAX_FRAME_BYTES) return false;
	const bytes = typeof Buffer !== "undefined" ? Buffer.byteLength(text) : new TextEncoder().encode(text).length;
	return bytes <= LINK_MAX_FRAME_BYTES;
}

export const LinkCloseCode = {
	helloTimeout: 4000,
	helloInvalid: 4001,
	tokenRejected: 4003,
	superseded: 4009,
	versionMismatch: 4010,
	/** Another process is connected with this runner's token and is still answering: this one waits, it does not take over. */
	duplicate: 4011,
	/** An admin refused this machine for this runner (device pinning). Reconnecting will not help. */
	deviceRejected: 4013,
	/** The device proof did not verify. */
	deviceProofInvalid: 4014,
	/** The API heard nothing from the runner for its silence limit (35 s). Before runner 0.37.2 this was `helloTimeout`. */
	silent: 4005,
	/** A call the runner should have answered quickly timed out while the link was silent too (`doc.apply`). */
	notAnswering: 4006,
} as const;

/**
 * How the runner's previous process ended, said in `hello` since 0.37.2: null when it stopped cleanly or there was
 * none. `oomKilled` and `restartCount` come from the runner's own container (`docker inspect`), when it runs in one.
 */
export const LinkPreviousExit = z.object({
	startedAt: z.string().max(40),
	oomKilled: z.boolean().nullable(),
	restartCount: z.number().int().min(0).nullable(),
});
export type LinkPreviousExit = z.infer<typeof LinkPreviousExit>;

/**
 * The machine a runner runs on. `publicKey` is the runner's device key
 * (Ed25519, raw, base64), made once in its data directory: holding it is
 * proven with a signature on every connection. `machineIdHash` is the sha256
 * of the device key and the OS machine id, so the raw id never leaves the
 * machine and a data directory copied to another machine shows up as a
 * different machine with the same key. Hostname, OS and arch are shown to
 * admins and decide nothing.
 */
export const LinkDevice = z.object({
	publicKey: z.string().min(40).max(64),
	machineIdHash: z.string().regex(/^[0-9a-f]{64}$/),
	hostname: z.string().max(255),
	os: z.string().max(40),
	arch: z.string().max(40),
});
export type LinkDevice = z.infer<typeof LinkDevice>;

/** What the runner signs with its device key to answer a challenge. */
export const deviceProofMessage = (nonce: string): string => `yard-runner-device:v1:${nonce}`;

/** `aa:bb:cc:dd:ee:ff`, lower case. */
export const MacAddress = z.string().regex(/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/);
export const Ipv4 = z.string().regex(/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/);

/**
 * How a machine can be woken, as it reports itself (`RunnerCapabilities.wake`, `machine-local.ts`): the hardware
 * address of its main interface and that network's broadcast address. Machines with the same broadcast are on one
 * network, so one of them can send the packet.
 */
export const WakeInfo = z.object({ mac: MacAddress, broadcast: Ipv4, gatewayMac: MacAddress.nullable().optional() });
export type WakeInfo = z.infer<typeof WakeInfo>;

export const RunnerCapabilities = z.object({
	os: z.string(),
	arch: z.string(),
	hostname: z.string(),
	cpus: z.number().int(),
	memBytes: z.number(),
	docker: z.string().nullable(),
	gpu: z.array(z.string()),
	display: z.boolean(),
	/** What the machine's owner set by hand (`yard runner config set gpu|display`) instead of what was detected. Absent from older runners. */
	declared: z.array(z.enum(["gpu", "display"])).max(2).optional(),
	driver: z.enum(["docker", "process"]),
	posixMode: z.enum(["host", "numeric", "off"]),
	/** Docker has the Sysbox runtime (`sysbox-runc`): workspaces may turn on "Docker inside containers". Since 0.19.0. */
	sandboxedDocker: z.boolean().optional(),
	/** Docker can hand boxes `/dev/kvm` (an Android emulator then runs in them); `gid` owns the device. Null: the machine has none. Since 0.40.0. */
	kvm: z.object({ gid: z.number().int() }).nullable().optional(),
	/** Why Docker on the host cannot see this runner's data directory (a container runner with a RUNNER_DATA_DIR outside its shared volume); boxes are refused while it is set. */
	dataDirProblem: z.string().max(1000).nullable().optional(),
	/** Hosting (protocol 3): whether Docker is there for apps, and how many app instances this machine offers. */
	hosting: z
		.object({
			docker: z.boolean(),
			maxApps: z.number().int().min(0),
			/** Runs an app's `release` step before its start. */
			release: z.boolean().optional(),
			/** Copies a volume to and from a bucket (`app.volume.export`, `app.volume.import`): an app moves with its saves. Since 0.70.0. */
			volumes: z.boolean().optional(),
			/** Logs the proxy's requests per app (`proxy` lines in `app.logs`). Since 0.70.0. */
			proxyLog: z.boolean().optional(),
		})
		.optional(),
	/** The org vault (decision 22): this runner has an encryption key, opens sealed secrets and answers the `vault.*` methods. */
	vault: z.boolean().optional(),
	/** A sign-in's CLI can be opened as a terminal (`pty.open` with `terminalId: "login-<loginId>"` attaches to it, never starts a shell). */
	loginTerminal: z.boolean().optional(),
	/** This org's quota on this runner: what its containers use against what it may (a limit left out is unlimited). */
	quota: z
		.object({
			orgId: z.string(),
			used: z.object({ boxes: z.number().int(), apps: z.number().int(), cpu: z.number(), memoryMb: z.number() }),
			limit: z.object({ boxes: z.number().int().optional(), apps: z.number().int().optional(), cpu: z.number().optional(), memoryMb: z.number().optional() }),
		})
		.optional(),
	/** The version of `runner-compose.yml` this runner was deployed from (its RUNNER_COMPOSE_VERSION); null when it was not deployed from that file. Since 0.29.0. */
	composeFile: z.number().int().min(0).nullable().optional(),
	/** How this runner was installed: the compiled executable (`yard update` swaps it) or a checkout run with `bun` (updated with git). Absent from older runners. */
	install: z.enum(["build", "checkout"]).optional(),
	/** A checkout's repository root, where `git pull && bun install` updates it. Null for a build. */
	checkoutRoot: z.string().max(1000).nullable().optional(),
	/** What a direct-mode runner found on its machine; absent in Docker mode, where the box image brings them. */
	tools: z
		.object({
			/** `git --version`, null when git is missing. */
			git: z.string().max(200).nullable(),
			/** `git lfs version`, null when git-lfs is missing. */
			gitLfs: z.string().max(200).nullable(),
			/** Agent CLIs found on PATH: claude, codex, cursor-agent. */
			agents: z.array(z.string().max(40)).max(10),
			/** Terminals can open (Windows: pywinpty importable; true elsewhere). */
			terminals: z.boolean(),
		})
		.optional(),
	/** Local control, set on the machine only (`protocol/control.ts`). Absent from runners before it. */
	control: RunnerControlState.optional(),
	/** Runs commands of other workspaces' projects (`remote.run`) and unpacks run output into projects (`container.remoteArtifacts`). Whether it may take them is the runner's `acceptsRemoteRuns` setting in Yard. */
	remoteRuns: z.boolean().optional(),
	/** Checkpoints and resumes live runs (`run.checkpoint` / `run.restore`, DM34). Absent: Move is disabled ("Update <machine> to move runs"). */
	runMove: z.boolean().optional(),
	/** How another machine on its network wakes it (Wake-on-LAN). Null: no interface to wake it by. Since 0.74.0. */
	wake: WakeInfo.nullable().optional(),
	/** Set up by the desktop app: a person sits at it, so Reveal can show its files. Since 0.74.0. */
	desktop: z.boolean().optional(),
	/** Versioned features (`objects@1`, `photos@1`): the API answers `runner_outdated` for a route whose feature is missing. */
	features: z.array(z.string().max(40)).max(64).optional(),
});
export type RunnerCapabilities = z.infer<typeof RunnerCapabilities>;

export const LinkHello = z.object({
	type: z.literal("hello"),
	protocol: z.number().int(),
	version: z.string(),
	capabilities: RunnerCapabilities,
	/** Random per runner process: a reconnect of the same process replaces its old connection, another process does not. */
	instance: z.string().max(64).optional(),
	/** Protocol 2: the machine, proven by the `challenge` / `proof` exchange that follows. */
	device: LinkDevice.optional(),
	/**
	 * The runner's X25519 encryption key (`<dataDir>/vault.key`), which org vault keys are wrapped for. `signature` is the
	 * device key's base64 Ed25519 signature over `encryptionKeyMessage(publicKey)`: the API keeps the key only when it
	 * verifies against the pinned device key.
	 */
	encryptionKey: z.object({ publicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/), signature: z.string().min(40).max(200) }).optional(),
	/** The previous runner process died without stopping (0.37.2): see `LinkPreviousExit`. */
	previousExit: LinkPreviousExit.nullable().optional(),
});

/** API → runner after a protocol-2 hello: sign this nonce with the device key. */
export const LinkChallenge = z.object({ type: z.literal("challenge"), nonce: z.string().min(16).max(128) });
/** Runner → API: base64 Ed25519 signature of `deviceProofMessage(nonce)`. */
export const LinkProof = z.object({ type: z.literal("proof"), signature: z.string().min(40).max(200) });
/** API → runner: this runner connected from another machine; it is held, without work, until an admin decides. */
export const LinkPending = z.object({ type: z.literal("pending"), reason: z.literal("device_change") });

export const LinkWelcome = z.object({
	type: z.literal("welcome"),
	runnerId: z.string(),
	serverTime: z.string(),
	/** Direct runner domains: the API's public keys for the tickets browsers bring (`kid` → raw Ed25519, base64). */
	directKeys: z.array(z.object({ kid: z.string(), publicKey: z.string() })).optional(),
	/** The web app's origins: the only pages a runner's direct endpoint answers. */
	webOrigins: z.array(z.string()).optional(),
	/** How the runner is listed on the Runners page, so its log says what it is connected as. */
	name: z.string().optional(),
	scope: z.enum(["official", "org", "personal"]).optional(),
	/** The organization an `org` runner belongs to. */
	org: z.string().nullable().optional(),
});

/**
 * A ticket's signed part. The browser gets it from the API and brings it to
 * the runner's own domain; the runner checks the signature with a key from
 * `welcome.directKeys`, then asks the API (`direct.authorize`) once.
 */
export const DirectTicketPayload = z.object({
	tid: z.string(),
	kid: z.string(),
	/** The runner the ticket is for. */
	aud: z.string(),
	/** The person. */
	sub: z.string(),
	ws: z.string(),
	ctr: z.string().nullable(),
	purpose: z.enum(["terminal", "file"]),
	terminalId: z.string().optional(),
	/** Seconds since the epoch; a ticket opens a connection only before this. */
	exp: z.number().int(),
});
export type DirectTicketPayload = z.infer<typeof DirectTicketPayload>;

/** What a runner signs with its device key to prove a direct URL answers as it. */
export const directProofMessage = (nonce: string): string => `yard-runner-direct:v1:${nonce}`;

export const LinkRpcRequest = z.object({
	type: z.literal("rpc.req"),
	id: z.string(),
	method: z.string(),
	params: z.unknown(),
});

export const LinkRpcResponse = z.object({
	type: z.literal("rpc.res"),
	id: z.string(),
	ok: z.boolean(),
	result: z.unknown().optional(),
	/** `detail` (runner 0.55.0+): what a failed command left behind, e.g. a git failure's `GitFailureDetail`. Redacted by the runner. */
	error: z.object({ code: z.string(), message: z.string(), detail: z.record(z.string(), z.unknown()).optional() }).optional(),
});

/** Stream chunk. `sid` is allocated by whoever opened the stream. */
export const LinkStreamData = z.object({
	type: z.literal("stream.data"),
	sid: z.string(),
	seq: z.number().int(),
	chunk: z.unknown(),
});

export const LinkStreamEnd = z.object({
	type: z.literal("stream.end"),
	sid: z.string(),
	code: z.number().int().optional(),
	error: z.string().optional(),
});

export const LinkEvent = z.object({
	type: z.literal("event"),
	name: z.string(),
	payload: z.unknown(),
});

export const LinkPing = z.object({ type: z.literal("ping"), t: z.number() });
/**
 * How busy the runner's machine is, sent with each pong since runner 0.8.1.
 * The whole machine, not one workspace: every number is null where the
 * machine cannot say.
 */
export const HostStats = z.object({
	/** How busy all cores were since the previous reading, 0–100. */
	cpuPercent: z.number().min(0).max(100).nullable(),
	/** The one-minute load average; null where there is none (Windows). */
	load1: z.number().min(0).nullable(),
	memUsedBytes: z.number().min(0).nullable(),
	memTotalBytes: z.number().min(0).nullable(),
	/** The disk the workspaces' homes are on. */
	diskUsedBytes: z.number().min(0).nullable(),
	diskTotalBytes: z.number().min(0).nullable(),
	/** The load gate (since runner 0.12.0): `ok`, or turns wait for load to come down. */
	load: z.enum(["ok", "pressured", "critical"]).optional(),
	/** Agent turns waiting in the runner's queue, and running. */
	queueLength: z.number().int().min(0).optional(),
	runningTurns: z.number().int().min(0).optional(),
});
export type HostStats = z.infer<typeof HostStats>;

/**
 * What one of a workspace's boxes uses against the limits its workspace
 * set, sampled with `docker stats` in the background since runner 0.13.1.
 * `cpuPercent` is Docker's figure (100 = one core); `cpuLimit` is in cores.
 * A limit is null when the workspace has none for that resource.
 */
export const BoxStats = z.object({
	/** The project's container slug; null for the workspace's own box. */
	container: z.string().nullable(),
	cpuPercent: z.number().min(0).nullable(),
	cpuLimit: z.number().min(0).nullable(),
	memBytes: z.number().min(0).nullable(),
	memLimitBytes: z.number().min(0).nullable(),
});
export type BoxStats = z.infer<typeof BoxStats>;

export const LinkPong = z.object({
	type: z.literal("pong"),
	t: z.number(),
	host: HostStats.optional(),
	/** The running boxes' numbers, by workspace id. Absent on the process driver and before runner 0.13.1. */
	boxes: z.record(z.string(), z.array(BoxStats)).optional(),
	/** The worst event-loop lag of the last minute, in ms (0.37.2): how long the runner could not answer anything. */
	loopLagMs: z.number().int().min(0).optional(),
});

export const LinkMessage = z.discriminatedUnion("type", [
	LinkHello,
	LinkWelcome,
	LinkChallenge,
	LinkProof,
	LinkPending,
	LinkRpcRequest,
	LinkRpcResponse,
	LinkStreamData,
	LinkStreamEnd,
	LinkEvent,
	LinkPing,
	LinkPong,
]);
export type LinkMessage = z.infer<typeof LinkMessage>;

/**
 * Typed method table. Each entry is `{ params, result }`; streams add
 * `stream: true` and return `{ sid }`. Later phases extend this table next
 * to the code that implements each method.
 */
export interface LinkMethodDef<P extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> {
	params: P;
	result: R;
}

export const defineMethod = <P extends z.ZodType, R extends z.ZodType>(params: P, result: R) =>
	({ params, result }) satisfies LinkMethodDef<P, R>;

export type MethodTable = Record<string, LinkMethodDef>;
export type MethodParams<T extends MethodTable, M extends keyof T> = z.input<T[M]["params"]>;
export type MethodResult<T extends MethodTable, M extends keyof T> = z.output<T[M]["result"]>;
