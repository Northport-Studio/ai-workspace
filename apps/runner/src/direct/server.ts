/**
 * Direct runner domains, the runner's side: an https endpoint browsers reach
 * on this runner's own address, so terminals and file downloads do not cross
 * the API twice, and (private content mode) a browser's direct session
 * (`/session`, `session.ts`) carries what the link no longer does. Off unless
 * `directListen` is set.
 *
 * Nothing here is served without a ticket except `/.well-known/yard-runner`,
 * which only proves (with the device key) that this address is this runner.
 * A ticket is signed by the API for this runner, names one person, one
 * workspace and one purpose, and is good for opening one connection within a
 * minute; the runner checks the signature itself and then asks the API
 * (`direct.authorize`) once, so a removed member or a replayed ticket is
 * refused. Tickets come in a header or a WebSocket subprotocol, never in a
 * URL, and are never logged.
 */
import { DirectTicketPayload, directProofMessage, PtyClientChunk } from "@yard/shared/protocol";
import { mimeFor, safeFileName } from "@yard/shared";
import type { Server, ServerWebSocket } from "bun";
import { readFileSync } from "node:fs";
import type { DeviceIdentity } from "../device.ts";
import { log } from "../log.ts";
import type { ApiChannel, RpcRegistry, StreamContext } from "../rpc.ts";
import type { DirectSessions, SessionPerson, SessionSocketData } from "./session.ts";

export interface DirectContext {
	runnerId: () => string | null;
	keys: () => { kid: string; publicKey: string }[];
	webOrigins: () => string[];
	device: () => DeviceIdentity | null;
	api: () => ApiChannel;
	registry: RpcRegistry;
	/** Browsers' direct sessions (`/session`, private content mode). */
	sessions: DirectSessions;
	version: string;
}

export interface DirectOptions {
	/** `host:port`, e.g. `127.0.0.1:7443` behind a proxy or `0.0.0.0:443` with certificate files. */
	listen: string;
	cert?: string | null;
	key?: string | null;
	/** Requests per minute per address. */
	perMinute?: number;
}

interface TerminalSocketData {
	kind: "terminal";
	ticket: DirectTicketPayload;
	stream: { data: ((chunk: unknown) => void)[]; end: ((info: { dropped: boolean }) => void)[] } | null;
	closed: boolean;
}

type SocketData = TerminalSocketData | SessionSocketData;

const TICKET_PROTOCOL = "yard-ticket.";
/** The subprotocol a session is answered with; the browser offers it next to its ticket. */
export const SESSION_PROTOCOL = "yard-session";

/** Checks a ticket's signature, audience, expiry and purpose. Null when it does not hold. */
export async function readTicket(raw: string, ctx: DirectContext, purpose: DirectTicketPayload["purpose"]): Promise<DirectTicketPayload | null> {
	const [body, signature] = raw.split(".");
	if (!body || !signature) return null;
	let payload: DirectTicketPayload;
	try {
		const parsed = DirectTicketPayload.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
		if (!parsed.success) return null;
		payload = parsed.data;
	} catch {
		return null;
	}
	const key = ctx.keys().find((k) => k.kid === payload.kid);
	if (!key) return null;
	try {
		const verifyKey = await crypto.subtle.importKey("raw", Buffer.from(key.publicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
		if (!(await crypto.subtle.verify({ name: "Ed25519" }, verifyKey, Buffer.from(signature, "base64url"), new TextEncoder().encode(body)))) return null;
	} catch {
		return null;
	}
	if (payload.aud !== ctx.runnerId() || payload.purpose !== purpose || payload.exp * 1000 < Date.now()) return null;
	return payload;
}

/** Starts the direct endpoint. Returns the server so the runner can stop it. */
export function startDirectServer(ctx: DirectContext, options: DirectOptions): Server<SocketData> {
	const [host, portText] = options.listen.includes(":") ? [options.listen.slice(0, options.listen.lastIndexOf(":")), options.listen.slice(options.listen.lastIndexOf(":") + 1)] : ["0.0.0.0", options.listen];
	const perMinute = options.perMinute ?? 120;
	const hits = new Map<string, { n: number; since: number }>();
	const limited = (ip: string): boolean => {
		const now = Date.now();
		const entry = hits.get(ip);
		if (!entry || now - entry.since > 60_000) {
			hits.set(ip, { n: 1, since: now });
			if (hits.size > 10_000) hits.clear();
			return false;
		}
		entry.n++;
		return entry.n > perMinute;
	};

	const cors = (origin: string | null): Record<string, string> =>
		origin && ctx.webOrigins().includes(origin) ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization", "access-control-allow-methods": "GET", vary: "origin" } : {};

	/** The API says whether this ticket may still be used (once), and for whom. */
	const authorizeFor = async (ticket: DirectTicketPayload): Promise<SessionPerson | false> => {
		try {
			const answer = await ctx.api().call("direct.authorize", { ticketId: ticket.tid });
			// An API from before direct sessions does not say who: such a person reads only.
			return answer.person ?? { id: ticket.sub, name: "Someone", canEdit: false, author: { name: "Someone", email: "someone@yard.invalid" } };
		} catch (err) {
			log.warn("direct_refused", { purpose: ticket.purpose, reason: err instanceof Error ? err.message : String(err) });
			return false;
		}
	};
	const authorize = async (ticket: DirectTicketPayload): Promise<boolean> => (await authorizeFor(ticket)) !== false;
	ctx.sessions.renew = async (raw) => {
		const ticket = await readTicket(raw, ctx, "session");
		const person = ticket ? await authorizeFor(ticket) : false;
		return ticket && person ? { ticket, person } : null;
	};
	const ticketIn = (req: Request): string | undefined =>
		(req.headers.get("sec-websocket-protocol") ?? "")
			.split(",")
			.map((p) => p.trim())
			.find((p) => p.startsWith(TICKET_PROTOCOL))
			?.slice(TICKET_PROTOCOL.length);

	const server = Bun.serve<SocketData, never>({
		hostname: host || "0.0.0.0",
		port: Number(portText),
		...(options.cert && options.key ? { tls: { cert: readFileSync(options.cert, "utf8"), key: readFileSync(options.key, "utf8") } } : {}),

		async fetch(req, srv) {
			const url = new URL(req.url);
			const peer = srv.requestIP(req)?.address ?? "unknown";
			// Behind the operator's proxy on this machine every request comes from loopback: the client is the first forwarded hop.
			const loopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
			const ip = (loopback && req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()) || peer;
			const origin = req.headers.get("origin");
			if (limited(ip)) return new Response("slow down", { status: 429 });

			if (url.pathname === "/.well-known/yard-runner") {
				const runnerId = ctx.runnerId();
				const device = ctx.device();
				const nonce = url.searchParams.get("nonce");
				// A probe from the web app (no nonce) only learns that this is a Yard runner, and which.
				const body: Record<string, string> = { runner: "yard", version: ctx.version, ...(runnerId ? { runnerId } : {}) };
				if (nonce && device?.signMessage && /^[A-Za-z0-9_-]{16,64}$/.test(nonce)) body.signature = await device.signMessage(directProofMessage(nonce));
				return Response.json(body, { headers: { "cache-control": "no-store", ...cors(origin), "access-control-allow-origin": "*" } });
			}

			if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
			if (origin && !ctx.webOrigins().includes(origin)) return new Response("origin not allowed", { status: 403 });

			if (url.pathname === "/session") {
				const raw = ticketIn(req);
				const ticket = raw ? await readTicket(raw, ctx, "session") : null;
				const person = ticket ? await authorizeFor(ticket) : false;
				if (!ticket || !person) return new Response("ticket refused", { status: 403 });
				// The subprotocol answered is a fixed name: the ticket is not echoed back.
				const upgraded = srv.upgrade(req, { data: { kind: "session", ticket, person, expiresAt: ticket.exp * 1000, session: null }, headers: { "sec-websocket-protocol": SESSION_PROTOCOL } });
				return upgraded ? undefined : new Response("expected a WebSocket", { status: 400 });
			}

			const terminal = url.pathname.match(/^\/terminals\/([A-Za-z0-9_-]{4,64})$/);
			if (terminal) {
				const raw = ticketIn(req);
				const ticket = raw ? await readTicket(raw, ctx, "terminal") : null;
				if (!ticket || ticket.terminalId !== terminal[1] || !(await authorize(ticket))) return new Response("ticket refused", { status: 403 });
				const upgraded = srv.upgrade(req, { data: { kind: "terminal", ticket, stream: null, closed: false }, headers: { "sec-websocket-protocol": `${TICKET_PROTOCOL}${raw}` } });
				return upgraded ? undefined : new Response("expected a WebSocket", { status: 400 });
			}

			if (url.pathname === "/files" && req.method === "GET") {
				const raw = req.headers.get("authorization")?.match(/^Yard-Ticket\s+(\S+)$/)?.[1];
				const ticket = raw ? await readTicket(raw, ctx, "file") : null;
				if (!ticket || !(await authorize(ticket))) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				const path = url.searchParams.get("path") ?? "";
				const root = ticket.ctr ? { workspaceId: ticket.ws, scope: "container" as const, container: ticket.ctr } : { workspaceId: ticket.ws, scope: "workspace" as const };
				try {
					const file = (await ctx.registry.dispatch("fs.read", { root, path, encoding: "base64", maxBytes: 512 * 1024 * 1024 }, "direct")) as { content: string };
					const type = mimeFor(path);
					return new Response(Buffer.from(file.content, "base64"), {
						headers: {
							...cors(origin),
							"content-type": type,
							"cache-control": "private, no-store",
							"content-disposition": (type.startsWith("image/") && type !== "image/svg+xml") || type.startsWith("video/") || type.startsWith("audio/") || type === "application/pdf" ? "inline" : `attachment; filename="${safeFileName(path)}"`,
							"x-content-type-options": "nosniff",
							"content-security-policy": "default-src 'none'; sandbox",
						},
					});
				} catch (err) {
					const code = (err as { code?: string }).code ?? "error";
					return new Response(code, { status: code === "not_found" ? 404 : code === "invalid_path" ? 400 : 500, headers: cors(origin) });
				}
			}

			return new Response("not found", { status: 404 });
		},

		websocket: {
			// A session carries whole files (25 MB uploads and reads, base64 in JSON).
			maxPayloadLength: 48 * 1024 * 1024,
			async open(ws: ServerWebSocket<SocketData>) {
				if (ws.data.kind === "session") return ctx.sessions.open(ws as ServerWebSocket<SessionSocketData>);
				const { ticket } = ws.data;
				const listeners = { data: [] as ((chunk: unknown) => void)[], end: [] as ((info: { dropped: boolean }) => void)[] };
				ws.data.stream = listeners;
				const stream: StreamContext = {
					sid: `direct-${ticket.tid}`,
					write: (chunk) => void ws.send(JSON.stringify(chunk)),
					end: (_code, error) => ws.close(error ? 1011 : 1000, error ?? "process_exited"),
					onData: (listener) => listeners.data.push(listener),
					onEnd: (listener) => listeners.end.push(listener),
				};
				try {
					await ctx.registry.openStream("pty.open", { workspaceId: ticket.ws, container: ticket.ctr ?? undefined, terminalId: ticket.terminalId!, cols: 80, rows: 24 }, stream, "direct");
				} catch (err) {
					ws.send(JSON.stringify({ type: "system", message: err instanceof Error ? err.message : "Could not start the terminal." }));
					ws.close(1011, "error");
				}
			},
			message(ws, raw) {
				if (ws.data.kind === "session") return void ctx.sessions.message(ws as ServerWebSocket<SessionSocketData>, raw);
				if (typeof raw !== "string") return;
				let parsed: ReturnType<typeof PtyClientChunk.safeParse>;
				try {
					parsed = PtyClientChunk.safeParse(JSON.parse(raw));
				} catch {
					return;
				}
				if (parsed.success) for (const listener of ws.data.stream?.data ?? []) listener(parsed.data);
			},
			close(ws) {
				if (ws.data.kind === "session") return ctx.sessions.close(ws as ServerWebSocket<SessionSocketData>);
				ws.data.closed = true;
				// Detaches this viewer; the shell stays for the next attach, as through the relay.
				for (const listener of ws.data.stream?.end ?? []) listener({ dropped: true });
			},
		},
	});
	log.info("direct_listening", { listen: options.listen, tls: !!(options.cert && options.key) });
	return server;
}
