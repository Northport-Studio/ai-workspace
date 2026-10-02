/**
 * Browser hub: one WebSocket per tab to `GET /ws` (session cookie).
 * Text frames are JSON and described here. Binary frames carry Yjs sync
 * messages: `[kind u8][docId length u8][docId utf8][payload]`.
 */
import { z } from "zod";

export const ClientSub = z.object({ type: z.literal("sub"), channel: z.string() });
export const ClientUnsub = z.object({ type: z.literal("unsub"), channel: z.string() });
export const ClientPing = z.object({ type: z.literal("ping") });
export const ClientPresence = z.object({
	type: z.literal("presence"),
	workspaceId: z.string(),
	view: z.string(),
	cursor: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
	selection: z.array(z.string()).optional(),
});

export const ClientMessage = z.discriminatedUnion("type", [ClientSub, ClientUnsub, ClientPing, ClientPresence]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export const ServerEventName = z.enum([
	"runner.status",
	"workspace.status",
	"container.status",
	"container.plan",
	"chat.delta",
	"chat.message",
	"chat.status",
	"chat.queue",
	"presence",
	"fs.changed",
	"git.changed",
	"canvas.dirty",
	"history.changed",
	"notification",
	"agent.login",
]);
export type ServerEventName = z.infer<typeof ServerEventName>;

export const ServerEvent = z.object({
	type: z.literal("event"),
	channel: z.string(),
	name: ServerEventName,
	payload: z.unknown(),
});
export const ServerSubAck = z.object({ type: z.literal("sub.ok"), channel: z.string() });
export const ServerSubError = z.object({ type: z.literal("sub.error"), channel: z.string(), code: z.string() });
export const ServerPong = z.object({ type: z.literal("pong") });
export const ServerHello = z.object({ type: z.literal("hello"), userId: z.string() });

export const ServerMessage = z.discriminatedUnion("type", [
	ServerEvent,
	ServerSubAck,
	ServerSubError,
	ServerPong,
	ServerHello,
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/** Channel names. Authorisation is per channel kind on `sub`. */
export const channels = {
	org: (id: string) => `org:${id}`,
	workspace: (id: string) => `ws:${id}`,
	container: (id: string) => `ctr:${id}`,
	user: (id: string) => `user:${id}`,
	doc: (id: string) => `doc:${id}`,
} as const;

export const BinaryKind = { sync: 0, awareness: 1 } as const;

export function encodeBinaryFrame(kind: number, docId: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
	const id = new TextEncoder().encode(docId);
	if (id.length > 255) throw new Error("doc id too long");
	const out = new Uint8Array(2 + id.length + payload.length);
	out[0] = kind;
	out[1] = id.length;
	out.set(id, 2);
	out.set(payload, 2 + id.length);
	return out;
}

export function decodeBinaryFrame(frame: Uint8Array): { kind: number; docId: string; payload: Uint8Array } {
	const kind = frame[0] ?? 0;
	const len = frame[1] ?? 0;
	const docId = new TextDecoder().decode(frame.subarray(2, 2 + len));
	return { kind, docId, payload: frame.subarray(2 + len) };
}
