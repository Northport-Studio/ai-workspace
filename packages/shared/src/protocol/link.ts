/**
 * Runner link: one outbound WebSocket from each runner to the API
 * (`GET /ws/runner`, bearer token). JSON text frames. RPC is bidirectional;
 * long-lived output (terminals, agent turns, logins) flows over streams.
 */
import { z } from "zod";

/**
 * 2: the hello names the runner's device, and the API checks it with a
 * challenge before `welcome` (runner device pinning). The API still accepts
 * 1 for one release, unpinned.
 */
export const LINK_PROTOCOL_VERSION = 2;
/** The oldest protocol the API still accepts. */
export const LINK_PROTOCOL_MIN = 1;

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
} as const;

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

export const RunnerCapabilities = z.object({
	os: z.string(),
	arch: z.string(),
	hostname: z.string(),
	cpus: z.number().int(),
	memBytes: z.number(),
	docker: z.string().nullable(),
	gpu: z.array(z.string()),
	display: z.boolean(),
	driver: z.enum(["docker", "process"]),
	posixMode: z.enum(["host", "numeric", "off"]),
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
	/** Private content mode is on: this runner refuses content calls on the link (set on the machine, not by the API). */
	private: z.boolean().optional(),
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
	/** `session`: a browser's direct session (`/session`), renewed over the socket with a fresh ticket before this one expires. */
	purpose: z.enum(["terminal", "file", "session"]),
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
	error: z.object({ code: z.string(), message: z.string() }).optional(),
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
});

/**
 * A browser's direct session (private content mode): one WebSocket to `wss://<runner>/session`, opened with a
 * `session` ticket and carrying the link's own `rpc.req` / `rpc.res` / `stream.*` / `event` frames for the calls a
 * private runner refuses on the link. The ticket lives a minute; the browser sends `renew` with a fresh one before it
 * runs out, and the runner closes the session when it does, so someone removed from the workspace is out within a
 * minute. `session` (runner → browser) answers the opening and every renewal.
 */
export const DirectSessionRenew = z.object({ type: z.literal("renew"), ticket: z.string().max(4096) });
export const DirectSessionState = z.object({
	type: z.literal("session"),
	/** Milliseconds since the epoch: the session closes then unless renewed. */
	expiresAt: z.number(),
	/** Whether this person may change things here (else reads only). */
	canEdit: z.boolean(),
});
/** Close codes of a direct session. */
export const DirectSessionClose = { expired: 4401, refused: 4403 } as const;

export const DirectSessionMessage = z.discriminatedUnion("type", [LinkRpcRequest, LinkRpcResponse, LinkStreamData, LinkStreamEnd, LinkEvent, DirectSessionRenew, DirectSessionState]);
export type DirectSessionMessage = z.infer<typeof DirectSessionMessage>;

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
