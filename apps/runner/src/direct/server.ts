/**
 * Direct runner domains, the runner's side: an https endpoint browsers reach
 * on this runner's own address, so terminals and file downloads do not cross
 * the API twice. Off unless `directListen` is set.
 *
 * Nothing here is served without a ticket except `/.well-known/yard-runner`,
 * which only proves (with the device key) that this address is this runner.
 * A ticket is signed by the API for this runner, names one person, one
 * workspace and one purpose, and is good for opening one connection within a
 * minute; the runner checks the signature itself and then asks the API
 * (`direct.authorize`) once, so a removed member or a replayed ticket is
 * refused. Tickets come in a header or a WebSocket subprotocol, never in a
 * URL, and are never logged. The one exception is a local preview's sign-in
 * (`local-preview.ts`): a tab or a frame sends no header, so its one-use
 * ticket is in the query and is answered with a redirect that drops it.
 */
import { type AppLogLine, DirectTicketPayload, directProofMessage, FILE_CHUNK_BYTES, FILE_STREAM_WINDOW, type FileStreamOut, PtyClientChunk, type RootRef } from "@yard/shared/protocol";
import { mimeFor, safeFileName } from "@yard/shared";
import type { Server, ServerWebSocket } from "bun";
import { readFileSync } from "node:fs";
import type { DeviceIdentity } from "../device.ts";
import { LOCAL_PREVIEW_AUTH_PATH, type LocalPreviewDeps, LocalPreviews, type PreviewSocket, previewHost } from "./local-preview.ts";
import { log } from "../log.ts";
import type { ApiChannel, RpcRegistry, StreamContext } from "../rpc.ts";

export interface DirectContext {
	runnerId: () => string | null;
	keys: () => { kid: string; publicKey: string }[];
	webOrigins: () => string[];
	device: () => DeviceIdentity | null;
	api: () => ApiChannel;
	registry: RpcRegistry;
	version: string;
	/** Local direct: hosted apps' logs, when this runner hosts apps (`GET /logs`). */
	appLogs?: () => { watchLogs(instanceId: string, since: number, tail: number, onLines: (lines: AppLogLine[]) => void): () => void } | null;
	/** Local direct: a port of a running project box, for local previews (`local-preview.ts`). */
	previewBox?: LocalPreviewDeps["open"];
}

/** A log stream says it is alive this often, so a proxy or the page notices one that died. */
const LOG_HEARTBEAT_MS = 25_000;

export interface DirectOptions {
	/** `host:port`, e.g. `127.0.0.1:7443` behind a proxy or `0.0.0.0:443` with certificate files. */
	listen: string;
	cert?: string | null;
	key?: string | null;
	/** Requests per minute per address. */
	perMinute?: number;
	/**
	 * Local direct (Yard for desktop): a listener on this computer's loopback for the web app in the desktop window.
	 * Host must be the loopback address itself (no DNS rebinding), every request but the proof needs an allowed Origin,
	 * and no forwarded address is trusted (there is no proxy in front).
	 */
	local?: boolean;
}

type SocketData = TerminalSocket | PreviewSocket;

interface TerminalSocket {
	kind: "terminal";
	ticket: DirectTicketPayload;
	stream: { data: ((chunk: unknown) => void)[]; end: ((info: { dropped: boolean }) => void)[] } | null;
	closed: boolean;
}

const TICKET_PROTOCOL = "yard-ticket.";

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

	const local = options.local === true;
	const cors = (origin: string | null): Record<string, string> =>
		origin && ctx.webOrigins().includes(origin) ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization", "access-control-allow-methods": local ? "GET, PUT" : "GET", vary: "origin" } : {};
	/** Local direct: the Host a page on this computer sends, for the port actually bound. */
	const loopbackHost = (host: string | null, port: number): boolean => host === `127.0.0.1:${port}` || host === `localhost:${port}` || host === `[::1]:${port}`;

	/** The API says whether this ticket may still be used (once). */
	const authorize = async (ticket: DirectTicketPayload, path?: string): Promise<boolean> => {
		try {
			await ctx.api().call("direct.authorize", { ticketId: ticket.tid, ...(path !== undefined ? { path } : {}) });
			return true;
		} catch (err) {
			log.warn("direct_refused", { purpose: ticket.purpose, reason: err instanceof Error ? err.message : String(err) });
			return false;
		}
	};

	/** Local previews: `<port>-<project>.localhost` on this listener, behind a preview ticket and then a cookie. */
	const previewBox = ctx.previewBox;
	const previews = local && previewBox ? new LocalPreviews({ readTicket: (raw) => readTicket(raw, ctx, "preview"), authorize: (ticket) => authorize(ticket), recheck: async (ticketId) => {
		try {
			await ctx.api().call("direct.recheck", { ticketId });
			return true;
		} catch (err) {
			log.warn("direct_refused", { purpose: "preview", reason: err instanceof Error ? err.message : String(err) });
			return false;
		}
	}, open: previewBox }) : null;

	const server = Bun.serve<SocketData, never>({
		hostname: local ? "127.0.0.1" : host || "0.0.0.0",
		port: Number(portText),
		...(options.cert && options.key ? { tls: { cert: readFileSync(options.cert, "utf8"), key: readFileSync(options.key, "utf8") } } : {}),

		async fetch(req, srv) {
			const url = new URL(req.url);
			const peer = srv.requestIP(req)?.address ?? "unknown";
			// Behind the operator's proxy on this machine every request comes from loopback: the client is the first forwarded hop.
			const loopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
			const ip = (!local && loopback && req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()) || peer;
			const origin = req.headers.get("origin");
			// A preview is a whole site (scripts, images, a dev server's hot reload): only its sign-in counts against the limit.
			const preview = previews ? previewHost(req.headers.get("host"), srv.port ?? 0) : null;
			if (preview && previews) {
				if (url.pathname === LOCAL_PREVIEW_AUTH_PATH && limited(ip)) return new Response("slow down", { status: 429 });
				return previews.fetch(req, preview, srv as unknown as Server<PreviewSocket>);
			}
			if (limited(ip)) return new Response("slow down", { status: 429 });
			// A name that resolves to 127.0.0.1 (DNS rebinding) brings its own Host: only the loopback address itself is served.
			if (local && !loopbackHost(req.headers.get("host"), srv.port ?? 0)) return new Response("host not allowed", { status: 421 });

			if (url.pathname === "/.well-known/yard-runner") {
				const runnerId = ctx.runnerId();
				const device = ctx.device();
				const nonce = url.searchParams.get("nonce");
				// A probe from the web app (no nonce) only learns that this is a Yard runner, and which.
				const body: Record<string, string> = { runner: "yard", version: ctx.version, ...(runnerId ? { runnerId } : {}) };
				if (nonce && device?.signMessage && /^[A-Za-z0-9_-]{16,64}$/.test(nonce)) body.signature = await device.signMessage(directProofMessage(nonce));
				return Response.json(body, { headers: { "cache-control": "no-store", ...cors(origin), "access-control-allow-origin": "*" } });
			}

			if (req.method === "OPTIONS") {
				const headers = cors(origin);
				// Private network access: a public https page asks before it reaches a loopback address.
				if (headers["access-control-allow-origin"] && req.headers.get("access-control-request-private-network") === "true") headers["access-control-allow-private-network"] = "true";
				return new Response(null, { status: 204, headers });
			}
			if (origin && !ctx.webOrigins().includes(origin)) return new Response("origin not allowed", { status: 403 });
			// On loopback anything on this computer can connect: only pages of the web app are served (a ticket is still needed).
			if (local && !origin) return new Response("origin not allowed", { status: 403 });

			const terminal = url.pathname.match(/^\/terminals\/([A-Za-z0-9_-]{4,64})$/);
			if (terminal) {
				const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim());
				const raw = offered.find((p) => p.startsWith(TICKET_PROTOCOL))?.slice(TICKET_PROTOCOL.length);
				const ticket = raw ? await readTicket(raw, ctx, "terminal") : null;
				if (!ticket || ticket.terminalId !== terminal[1] || !(await authorize(ticket))) return new Response("ticket refused", { status: 403 });
				const upgraded = srv.upgrade(req, { data: { kind: "terminal", ticket, stream: null, closed: false }, headers: { "sec-websocket-protocol": `${TICKET_PROTOCOL}${raw}` } });
				return upgraded ? undefined : new Response("expected a WebSocket", { status: 400 });
			}

			if (url.pathname === "/files" && req.method === "GET") {
				const raw = req.headers.get("authorization")?.match(/^Yard-Ticket\s+(\S+)$/)?.[1];
				const ticket = raw ? await readTicket(raw, ctx, "file") : null;
				const path = url.searchParams.get("path") ?? "";
				// A file of the workspace root is named to the API, which checks it as through its own file routes.
				if (!ticket || !(await authorize(ticket, ticket.ctr ? undefined : path))) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				const root = ticket.ctr ? { workspaceId: ticket.ws, scope: "container" as const, container: ticket.ctr } : { workspaceId: ticket.ws, scope: "workspace" as const };
				try {
					// Read in chunks from the opened file as the browser takes them, never the whole file at once.
					const file = await openFileBody(ctx.registry, root, path);
					const type = mimeFor(path);
					return new Response(file.body, {
						headers: {
							...cors(origin),
							"content-type": type,
							"content-length": String(file.size),
							"cache-control": "private, no-store",
							"content-disposition": (type.startsWith("image/") && type !== "image/svg+xml") || type.startsWith("video/") || type.startsWith("audio/") || type === "application/pdf" ? "inline" : `attachment; filename="${safeFileName(path)}"`,
							"x-content-type-options": "nosniff",
							"content-security-policy": "default-src 'none'; sandbox",
						},
					});
				} catch (err) {
					const code = (err as { code?: string }).code ?? "error";
					return new Response(code, { status: code === "not_found" ? 404 : code === "invalid_path" || code === "not_a_file" ? 400 : code === "too_large" ? 413 : 500, headers: cors(origin) });
				}
			}

			// Uploads only on loopback (Yard for desktop): the ticket names the path and the size, so the API decided both.
			if (local && url.pathname === "/files" && req.method === "PUT") {
				const raw = req.headers.get("authorization")?.match(/^Yard-Ticket\s+(\S+)$/)?.[1];
				const ticket = raw ? await readTicket(raw, ctx, "upload") : null;
				const path = url.searchParams.get("path") ?? "";
				const length = Number(req.headers.get("content-length") ?? Number.NaN);
				if (!ticket || ticket.path !== path || ticket.size === undefined) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				if (!Number.isInteger(length) || length !== ticket.size) return new Response("size_mismatch", { status: 400, headers: cors(origin) });
				if (!req.body || !(await authorize(ticket))) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				const root = ticket.ctr ? { workspaceId: ticket.ws, scope: "container" as const, container: ticket.ctr } : { workspaceId: ticket.ws, scope: "workspace" as const };
				log.info("direct_opened", { purpose: "upload", workspaceId: ticket.ws, local: true });
				try {
					const bytes = await writeFileBody(ctx.registry, root, path, ticket.size, req.body);
					return Response.json({ path, size: bytes }, { headers: { ...cors(origin), "cache-control": "no-store" } });
				} catch (err) {
					const code = (err as { code?: string }).code ?? "error";
					return new Response(code, { status: code === "too_large" ? 413 : code === "invalid_path" || code === "incomplete" || code === "cancelled" ? 400 : 500, headers: cors(origin) });
				}
			}

			// An app's log on loopback (Yard for desktop): newline-delimited JSON, `{"lines":[…]}` per batch (the backlog
			// first), `{}` as a heartbeat, until the page stops reading.
			if (local && url.pathname === "/logs" && req.method === "GET") {
				const raw = req.headers.get("authorization")?.match(/^Yard-Ticket\s+(\S+)$/)?.[1];
				const ticket = raw ? await readTicket(raw, ctx, "logs") : null;
				const instanceId = url.searchParams.get("instance") ?? "";
				const since = Math.max(0, Math.floor(Number(url.searchParams.get("since") ?? 0)) || 0);
				const logs = ctx.appLogs?.() ?? null;
				if (!ticket || !ticket.instanceId || ticket.instanceId !== instanceId) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				if (!logs) return new Response("no_hosting", { status: 404, headers: cors(origin) });
				if (!(await authorize(ticket))) return new Response("ticket refused", { status: 403, headers: cors(origin) });
				log.info("direct_opened", { purpose: "logs", workspaceId: ticket.ws, local: true });
				return new Response(logStreamBody(logs, instanceId, since), {
					headers: { ...cors(origin), "content-type": "application/x-ndjson", "cache-control": "no-store", "x-content-type-options": "nosniff" },
				});
			}

			return new Response("not found", { status: 404 });
		},

		websocket: {
			async open(ws: ServerWebSocket<SocketData>) {
				if (ws.data.kind === "preview") return previews?.websocket.open(ws as ServerWebSocket<PreviewSocket>);
				const { ticket } = ws.data;
				const listeners = { data: [] as ((chunk: unknown) => void)[], end: [] as ((info: { dropped: boolean }) => void)[] };
				ws.data.stream = listeners;
				log.info("direct_opened", { purpose: "terminal", workspaceId: ticket.ws, ...(local ? { local: true } : {}) });
				const stream: StreamContext = {
					sid: `direct-${ticket.tid}`,
					write: (chunk) => void ws.send(JSON.stringify(chunk)),
					end: (_code, error) => ws.close(error ? 1011 : 1000, error ?? "process_exited"),
					onData: (listener) => listeners.data.push(listener),
					onEnd: (listener) => listeners.end.push(listener),
				};
				try {
					await ctx.registry.openStream("pty.open", { workspaceId: ticket.ws, container: ticket.ctr ?? undefined, terminalId: ticket.terminalId!, cols: 80, rows: 24 }, stream);
				} catch (err) {
					ws.send(JSON.stringify({ type: "system", message: err instanceof Error ? err.message : "Could not start the terminal." }));
					ws.close(1011, "error");
				}
			},
			message(ws, raw) {
				if (ws.data.kind === "preview") return previews?.websocket.message(ws as ServerWebSocket<PreviewSocket>, raw);
				if (typeof raw !== "string") return;
				let parsed: ReturnType<typeof PtyClientChunk.safeParse>;
				try {
					parsed = PtyClientChunk.safeParse(JSON.parse(raw));
				} catch {
					return;
				}
				if (parsed.success) for (const listener of ws.data.stream?.data ?? []) listener(parsed.data);
			},
			close(ws, code, reason) {
				if (ws.data.kind === "preview") return previews?.websocket.close(ws as ServerWebSocket<PreviewSocket>, code, reason);
				ws.data.closed = true;
				// Detaches this viewer; the shell stays for the next attach, as through the relay.
				for (const listener of ws.data.stream?.end ?? []) listener({ dropped: true });
			},
		},
	});

	log.info("direct_listening", { listen: local ? `127.0.0.1:${server.port}` : options.listen, tls: !!(options.cert && options.key), ...(local ? { local: true } : {}) });
	return server;
}

/** The body of a `/logs` response: each batch of lines as one JSON line, a heartbeat now and then, stopped when the page goes. */
export function logStreamBody(logs: NonNullable<ReturnType<NonNullable<DirectContext["appLogs"]>>>, instanceId: string, since: number, heartbeatMs = LOG_HEARTBEAT_MS): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	let stop: (() => void) | null = null;
	let beat: ReturnType<typeof setInterval> | null = null;
	const close = () => {
		stop?.();
		stop = null;
		if (beat) clearInterval(beat);
		beat = null;
	};
	return new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (value: object) => {
				try {
					controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
				} catch {
					close();
				}
			};
			stop = logs.watchLogs(instanceId, since, 500, (lines) => send({ lines }));
			beat = setInterval(() => send({}), heartbeatMs);
		},
		cancel: close,
	});
}

let fileStreams = 0;

/**
 * A file opened through `fs.readStream` on this runner's own registry (so its guard runs as for the API), as a body
 * read as it is consumed: each chunk taken is acked, so the file is read no faster than the browser downloads it.
 * Opening throws like the stream does (`not_found`, `too_large`, …); a body cut off before its end errors.
 */
async function openFileBody(registry: RpcRegistry, root: RootRef, path: string): Promise<{ size: number; body: ReadableStream<Uint8Array> }> {
	const fromBody: ((chunk: unknown) => void)[] = [];
	const closed: ((info: { dropped: boolean }) => void)[] = [];
	const queue: Buffer[] = [];
	let size: number | null = null;
	let finished = false;
	let failure: Error | null = null;
	let wake: (() => void) | null = null;
	const kick = () => {
		const w = wake;
		wake = null;
		w?.();
	};
	const next = () => new Promise<void>((resolve) => (wake = resolve));
	const stream: StreamContext = {
		sid: `direct-file-${++fileStreams}`,
		write: (chunk) => {
			const c = chunk as FileStreamOut;
			if (c.type === "head") size = c.size;
			else if (c.type === "data") queue.push(Buffer.from(c.data, "base64"));
			else if (c.type === "end") finished = true;
			else if (c.type === "error") failure = new Error(c.message);
			kick();
		},
		end: () => {
			if (!finished && !failure) failure = new Error("the file stream ended early");
			kick();
		},
		onData: (listener) => fromBody.push(listener),
		onEnd: (listener) => closed.push(listener),
	};
	await registry.openStream("fs.readStream", { root, path }, stream);
	while (size === null && !failure) await next();
	if (size === null) throw failure;
	let taken = 0;
	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			while (!queue.length && !finished && !failure) await next();
			const data = queue.shift();
			if (data) {
				controller.enqueue(data);
				taken++;
				for (const listener of fromBody) listener({ type: "ack", n: taken });
			} else if (failure) controller.error(failure);
			else controller.close();
		},
		cancel() {
			for (const listener of closed) listener({ dropped: false });
		},
	});
	return { size, body };
}

/**
 * A request body written through `fs.writeStream` on this runner's own registry (so the jail and ownership apply as
 * for an upload relayed by the API): chunks of `FILE_CHUNK_BYTES` with at most `FILE_STREAM_WINDOW` unacked, then
 * `end`. Resolves with the bytes written once the file is in place; throws the stream's error (`too_large`, …).
 */
async function writeFileBody(registry: RpcRegistry, root: RootRef, path: string, size: number, body: ReadableStream<Uint8Array>): Promise<number> {
	const toHandler: ((chunk: unknown) => void)[] = [];
	const closed: ((info: { dropped: boolean }) => void)[] = [];
	let acked = 0;
	let outcome: { bytes: number } | (Error & { code?: string }) | null = null;
	// Set by the stream's callbacks, which the compiler does not see run.
	const settled = () => outcome;
	let wake: (() => void) | null = null;
	const kick = () => {
		const w = wake;
		wake = null;
		w?.();
	};
	const wait = async (ready: () => boolean) => {
		while (!ready()) await new Promise<void>((resolve) => (wake = resolve));
	};
	const stream: StreamContext = {
		sid: `direct-upload-${++fileStreams}`,
		write: (chunk) => {
			const c = chunk as FileStreamOut | { type: "ack"; n: number };
			if (c.type === "ack") acked = Math.max(acked, c.n);
			else if (c.type === "end") outcome = { bytes: c.bytes };
			else if (c.type === "error") outcome = Object.assign(new Error(c.message), { code: c.code });
			kick();
		},
		end: () => {
			if (!outcome) outcome = Object.assign(new Error("the file stream ended early"), { code: "cancelled" });
			kick();
		},
		onData: (listener) => toHandler.push(listener),
		onEnd: (listener) => closed.push(listener),
	};
	await registry.openStream("fs.writeStream", { root, path, size }, stream);
	const send = (chunk: FileStreamOut) => {
		for (const listener of toHandler) listener(chunk);
	};
	let sent = 0;
	let bytes = 0;
	const reader = body.getReader();
	try {
		let pending = Buffer.alloc(0);
		const flush = async (data: Buffer) => {
			await wait(() => !!outcome || sent - acked < FILE_STREAM_WINDOW);
			if (outcome) return;
			send({ type: "data", data: data.toString("base64") });
			sent++;
			bytes += data.length;
		};
		while (!outcome) {
			const { done, value } = await reader.read();
			if (done) break;
			pending = pending.length ? Buffer.concat([pending, value]) : Buffer.from(value);
			while (pending.length >= FILE_CHUNK_BYTES && !outcome) {
				await flush(pending.subarray(0, FILE_CHUNK_BYTES));
				pending = pending.subarray(FILE_CHUNK_BYTES);
			}
			// More than the ticket allows: the write is refused anyway, so stop reading.
			if (bytes + pending.length > size) break;
		}
		if (!outcome && pending.length) await flush(pending);
		if (!outcome) send({ type: "end", bytes });
		await wait(() => !!outcome);
	} catch (err) {
		// The browser went away mid-upload: nothing is left behind (the write happens beside the target).
		for (const listener of closed) listener({ dropped: true });
		throw Object.assign(err instanceof Error ? err : new Error(String(err)), { code: "cancelled" });
	} finally {
		reader.releaseLock();
	}
	const result = settled();
	if (!result) throw Object.assign(new Error("the file stream ended early"), { code: "cancelled" });
	if (result instanceof Error) throw result;
	return result.bytes;
}
