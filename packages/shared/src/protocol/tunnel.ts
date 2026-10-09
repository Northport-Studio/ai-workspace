/**
 * The edge tunnel (docs/hosting.md, Tunnels): one WebSocket from a customer
 * runner to the edge (`wss://edge.<edge domain>/__yard/tunnel`, the ticket in
 * the subprotocol), carrying many HTTP exchanges and WebSockets at once as
 * streams. The edge opens a stream for each visitor request; the runner sends
 * it to its local proxy and streams the answer back.
 *
 * Frames are JSON text; bodies travel base64 in `data` frames of at most
 * `TUNNEL_FRAME_BYTES`. Flow control is a window per stream: a side sends no
 * more than `TUNNEL_WINDOW_BYTES` of body the other has not acknowledged with
 * `window`.
 */
import { z } from "zod";

/** Streams open at once on one tunnel. */
export const TUNNEL_MAX_STREAMS = 256;
/** The largest body chunk one `data` frame carries (before base64). */
export const TUNNEL_FRAME_BYTES = 64 * 1024;
/** Unacknowledged body bytes a side may have in flight per stream. */
export const TUNNEL_WINDOW_BYTES = 1024 * 1024;
/** The largest WebSocket message that crosses the tunnel; a larger one closes the socket (1009). */
export const TUNNEL_WS_MESSAGE_BYTES = 1024 * 1024;

const Stream = z.number().int().min(1).max(2 ** 31);
const Headers = z.array(z.tuple([z.string().max(256), z.string().max(16_384)])).max(200);

export const TunnelFrame = z.discriminatedUnion("type", [
	/** Edge → runner: a visitor's request. The body follows as `data` frames and an `end`. */
	z.object({
		type: z.literal("open"),
		stream: Stream,
		host: z.string().max(253),
		method: z.string().max(16),
		path: z.string().max(16_384),
		headers: Headers,
		remoteAddr: z.string().max(64),
		/** The visitor asked for a WebSocket: the runner answers `ws.open` (accepted) or `response` (refused). */
		websocket: z.boolean().optional(),
	}),
	/** Runner → edge: the answer's status and headers; its body follows as `data` frames and an `end`. */
	z.object({ type: z.literal("response"), stream: Stream, status: z.number().int().min(100).max(599), headers: Headers }),
	z.object({ type: z.literal("data"), stream: Stream, data: z.string().max(Math.ceil((TUNNEL_FRAME_BYTES * 4) / 3) + 4) }),
	z.object({ type: z.literal("end"), stream: Stream }),
	/** Either side gives up on a stream. */
	z.object({ type: z.literal("reset"), stream: Stream, reason: z.string().max(200).optional() }),
	/** Edge → runner: the visitor's request was a WebSocket upgrade; the runner answers `ws.open` (accepted) or `response` (refused). */
	z.object({ type: z.literal("ws.open"), stream: Stream, protocol: z.string().max(256).optional() }),
	/** One WebSocket message, whole (at most `TUNNEL_WS_MESSAGE_BYTES`). */
	z.object({ type: z.literal("ws.frame"), stream: Stream, binary: z.boolean(), data: z.string().max(Math.ceil((TUNNEL_WS_MESSAGE_BYTES * 4) / 3) + 4) }),
	z.object({ type: z.literal("ws.close"), stream: Stream, code: z.number().int().optional(), reason: z.string().max(123).optional() }),
	/** The receiver took `bytes` more of the stream's body: the sender may send that much more. */
	z.object({ type: z.literal("window"), stream: Stream, bytes: z.number().int().min(1) }),
	z.object({ type: z.literal("ping"), t: z.number() }),
	z.object({ type: z.literal("pong"), t: z.number() }),
]);
export type TunnelFrame = z.infer<typeof TunnelFrame>;

/** Headers that belong to one hop and never cross the tunnel. */
export const HOP_HEADERS = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authenticate", "proxy-authorization", "sec-websocket-key", "sec-websocket-accept", "sec-websocket-extensions", "sec-websocket-version"]);
