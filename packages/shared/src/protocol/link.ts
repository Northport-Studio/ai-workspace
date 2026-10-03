/**
 * Runner link: one outbound WebSocket from each runner to the API
 * (`GET /ws/runner`, bearer token). JSON text frames. RPC is bidirectional;
 * long-lived output (terminals, agent turns, logins) flows over streams.
 */
import { z } from "zod";

export const LINK_PROTOCOL_VERSION = 1;

export const LinkCloseCode = {
	helloTimeout: 4000,
	helloInvalid: 4001,
	tokenRejected: 4003,
	superseded: 4009,
	versionMismatch: 4010,
	/** Another process is connected with this runner's token and is still answering: this one waits, it does not take over. */
	duplicate: 4011,
} as const;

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
});

export const LinkWelcome = z.object({
	type: z.literal("welcome"),
	runnerId: z.string(),
	serverTime: z.string(),
});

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
export const LinkPong = z.object({ type: z.literal("pong"), t: z.number() });

export const LinkMessage = z.discriminatedUnion("type", [
	LinkHello,
	LinkWelcome,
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
