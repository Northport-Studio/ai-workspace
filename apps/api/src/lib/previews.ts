/**
 * Private previews of servers running in a project's box (docs/previews.md).
 *
 * Every port a project's box listens on has an address `<port>-<slug>-<project id>.<preview domain>`, served by
 * the API process itself: a request for such a host is not Yard's API, it is relayed to the project's runner over
 * its link (`preview.open`, edge-tunnel frames) and from there into the box. No hosting runner, Traefik or public
 * tunnel is involved, and the runner opens no port.
 *
 * Only people who can see the project open it: the web app (or `yard app ticket`) asks for a ticket (HMAC, five
 * minutes, one host), the host's `/__yard/auth` turns it into a host-only cookie for twelve hours, and every request
 * checks the person's access again (cached for half a minute). Yard's own session cookie never reaches the server in
 * the box, and the box's answers cannot set it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { RequestError } from "@yard/shared";
import type { BoxPort, PreviewOpen, PreviewPorts } from "@yard/shared/contract";
import { HOP_HEADERS, HOSTED_AUTH_PATH, HOSTED_TICKET_HEADER, TUNNEL_WS_MESSAGE_BYTES, TunnelFrame } from "@yard/shared/protocol";
import { BodyTooLarge, headerPairs, InBody, OutBody } from "@yard/shared/tunnel-mux";
import { SESSION_COOKIE } from "../auth/session.ts";
import type { AppDeps } from "../deps.ts";
import type { Env } from "../env.ts";
import type { WsData, WsRoute } from "../ws/router.ts";
import type { ContainerRow } from "./containers.ts";
import type { RunnerStreamHandle } from "./link-registry.ts";
import { workspaceAccess } from "./workspace-scope.ts";

export const PREVIEW_COOKIE = "__yard_preview";
const TICKET_MS = 5 * 60_000;
const SESSION_MS = 12 * 60 * 60_000;
const ACCESS_CACHE_MS = 30_000;
const RESPONSE_TIMEOUT_MS = 60_000;
/** The largest request body a preview takes (an upload to a dev server). */
const MAX_BODY_BYTES = 64 * 1024 * 1024;
/** Frames of one stream are always stream 1: each link stream carries one exchange. */
const S = 1;
const YARD_COOKIES = new Set([SESSION_COOKIE, PREVIEW_COOKIE]);

const b64u = (b: Buffer) => b.toString("base64url");

/** Where previews are served: `PREVIEW_URL`, or on a local instance `http://preview.localhost:<API port>`. */
export function previewBase(env: Pick<Env, "PREVIEW_URL" | "PUBLIC_API_URL">): { scheme: "http" | "https"; domain: string; port: string } | null {
	let raw = env.PREVIEW_URL;
	if (!raw) {
		try {
			const api = new URL(env.PUBLIC_API_URL);
			if (api.hostname === "localhost" || api.hostname === "127.0.0.1") raw = `http://preview.localhost${api.port ? `:${api.port}` : ""}`;
		} catch {
			return null;
		}
	}
	if (!raw) return null;
	try {
		const url = new URL(raw);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		return { scheme: url.protocol === "https:" ? "https" : "http", domain: url.hostname.toLowerCase(), port: url.port ? `:${url.port}` : "" };
	} catch {
		return null;
	}
}

/** One DNS label: the port, the project's slug (cut, for people to read) and its id (what it is looked up by). */
export function previewLabel(row: Pick<ContainerRow, "id" | "slug">, port: number): string {
	const slug = row.slug.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30).replace(/^-+|-+$/g, "");
	return [String(port), slug, row.id.replace(/^ctr_/, "")].filter(Boolean).join("-");
}

const LABEL = /^(\d{1,5})-(?:[a-z0-9-]*-)?([0-9a-z]{26})$/;

interface Claims {
	h: string;
	sub: string;
	exp: number;
}

interface Target {
	row: ContainerRow;
	port: number;
	host: string;
}

interface SocketData {
	stream: RunnerStreamHandle;
	pending: TunnelFrame[];
	ws: ServerWebSocket<WsData> | null;
	/** Whose ticket opened it, for which workspace: it closes when they lose access (`onAccessChanged`). */
	userId: string;
	workspaceId: string;
}

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
	return new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store", ...extra } });
}

const page = (title: string, body: string, status = 200) =>
	new Response(
		`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:20px">${title}</h1><p>${body}</p></main>`,
		{ status, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" } },
	);

function cookieValue(header: string | null, name: string): string | null {
	for (const part of (header ?? "").split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === name) return v.join("=");
	}
	return null;
}

function withoutYardCookies(cookie: string | null): string | null {
	if (!cookie) return null;
	const kept = cookie
		.split(";")
		.map((p) => p.trim())
		.filter((p) => p && !YARD_COOKIES.has(p.split("=")[0]!.trim()));
	return kept.length ? kept.join("; ") : null;
}

/** A path on the same host only: `next` must not send the browser elsewhere. */
function sameHostPath(next: string | null): string {
	return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

export class Previews {
	readonly base: ReturnType<typeof previewBase>;
	private readonly key: Buffer;
	private readonly access = new Map<string, number>();
	/** Visitors' sockets open now, checked again when someone's access changes. */
	private readonly sockets = new Set<SocketData>();
	/** The WebSocket endpoint visitors' sockets are attached to (not matched by path: by host, in `fetch`). */
	readonly route: WsRoute<SocketData>;

	constructor(
		private readonly deps: AppDeps,
		masterKey: Buffer,
	) {
		this.base = previewBase(deps.env);
		deps.terminalAccessChanged.push((change) => this.onAccessChanged(change));
		this.key = createHmac("sha256", masterKey).update("yard-preview:v1").digest();
		this.route = {
			name: "preview",
			match: () => null,
			upgrade: () => plain(404, "not found"),
			open: (ws, data) => {
				data.ws = ws;
				this.sockets.add(data);
				for (const frame of data.pending.splice(0)) this.toVisitor(data, frame);
			},
			message: (ws, data, message) => {
				const bytes = typeof message === "string" ? Buffer.from(message, "utf8") : message;
				if (bytes.byteLength > TUNNEL_WS_MESSAGE_BYTES) return ws.close(1009, "message too big");
				data.stream.write({ type: "ws.frame", stream: S, binary: typeof message !== "string", data: bytes.toString("base64") } satisfies TunnelFrame);
			},
			close: (_ws, data, code) => {
				this.sockets.delete(data);
				data.stream.write({ type: "ws.close", stream: S, code: code === 1000 || code >= 3000 ? code : 1000 } satisfies TunnelFrame);
				data.stream.close();
			},
		};
	}

	get enabled(): boolean {
		return this.base !== null;
	}

	/**
	 * Someone's access changed (`lib/access-changed.ts`): what was cached for them (or that workspace) is forgotten, so
	 * their next request is checked at once, and an open socket (a dev server's hot reload) whose person no longer has
	 * the workspace closes.
	 */
	async onAccessChanged(change: { userId?: string; workspaceId?: string; orgId?: string }): Promise<void> {
		for (const key of [...this.access.keys()]) {
			const [userId, workspaceId] = key.split(":");
			if ((change.userId && userId === change.userId) || (change.workspaceId && workspaceId === change.workspaceId) || (!change.userId && !change.workspaceId)) this.access.delete(key);
		}
		for (const data of [...this.sockets]) {
			if (change.userId && data.userId !== change.userId) continue;
			if (change.workspaceId && !change.userId && data.workspaceId !== change.workspaceId) continue;
			if (await workspaceAccess(this.deps.db, data.userId, data.workspaceId)) continue;
			this.sockets.delete(data);
			data.ws?.close(4403, "access_revoked");
		}
	}

	// ---- addresses ----

	host(row: Pick<ContainerRow, "id" | "slug">, port: number): string | null {
		return this.base ? `${previewLabel(row, port)}.${this.base.domain}` : null;
	}

	url(row: Pick<ContainerRow, "id" | "slug">, port: number, path = "/"): string {
		const host = this.host(row, port);
		return host && this.base ? `${this.base.scheme}://${host}${this.base.port}${path}` : "";
	}

	/** Whether a hostname is a preview's (one label under the preview domain). */
	owns(hostname: string): boolean {
		if (!this.base) return false;
		const host = hostname.toLowerCase().replace(/:\d+$/, "");
		const suffix = `.${this.base.domain}`;
		return host.endsWith(suffix) && !host.slice(0, -suffix.length).includes(".") && host.length > suffix.length;
	}

	private async target(hostname: string): Promise<Target | null> {
		if (!this.base || !this.owns(hostname)) return null;
		const host = hostname.toLowerCase().replace(/:\d+$/, "");
		const label = host.slice(0, -this.base.domain.length - 1);
		const m = LABEL.exec(label);
		if (!m) return null;
		const port = Number(m[1]);
		if (port < 1 || port > 65535) return null;
		const row = await this.deps.containers.byId(`ctr_${m[2]}`);
		// The label is canonical: a stale slug or any other spelling of it is not this project's address.
		if (!row || row.deletedAt || previewLabel(row, port) !== label) return null;
		return { row, port, host };
	}

	// ---- tickets and the cookie ----

	private sign(claims: Claims): string {
		const body = b64u(Buffer.from(JSON.stringify({ ...claims, n: randomBytes(6).toString("base64url") })));
		return `${body}.${b64u(createHmac("sha256", this.key).update(body).digest())}`;
	}

	private verify(token: string | null, host: string): Claims | null {
		const [body, sig] = (token ?? "").split(".");
		if (!body || !sig) return null;
		const expected = createHmac("sha256", this.key).update(body).digest();
		const given = Buffer.from(sig, "base64url");
		if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
		try {
			const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Claims;
			if (typeof claims.sub !== "string" || typeof claims.exp !== "number" || claims.exp < Date.now() || claims.h !== host) return null;
			return claims;
		} catch {
			return null;
		}
	}

	/** Whether this person may open this project's previews now: they can see its workspace. Cached briefly. */
	private async allowed(userId: string, row: ContainerRow): Promise<boolean> {
		const key = `${userId}:${row.workspaceId}`;
		const until = this.access.get(key);
		if (until && until > Date.now()) return true;
		const ok = !!(await workspaceAccess(this.deps.db, userId, row.workspaceId));
		if (ok) this.access.set(key, Date.now() + ACCESS_CACHE_MS);
		else this.access.delete(key);
		if (this.access.size > 10_000) this.access.clear();
		return ok;
	}

	/** A ticket that opens one preview host for this person; `onlyContainer` limits it to one project (a box's own). */
	async mintTicket(userId: string, rawUrl: string, onlyContainer?: string): Promise<{ redirect: string; ticket: string; expiresAt: string }> {
		let url: URL;
		try {
			url = new URL(rawUrl);
		} catch {
			throw new RequestError(400, "invalid_url", "Not a URL.");
		}
		const found = await this.target(url.hostname);
		if (!found || (onlyContainer && found.row.id !== onlyContainer) || !(await this.allowed(userId, found.row))) throw new RequestError(404, "not_found", "There is no preview of yours at this address.");
		const exp = Date.now() + TICKET_MS;
		const ticket = this.sign({ h: found.host, sub: userId, exp });
		const next = `${url.pathname}${url.search}` || "/";
		const redirect = `${this.base!.scheme}://${url.host}${HOSTED_AUTH_PATH}?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(next)}`;
		return { redirect, ticket, expiresAt: new Date(exp).toISOString() };
	}

	/** Opens a port of a project for the caller (who can see it): its address and a signed way in. */
	async open(userId: string, row: ContainerRow, port: number, path = "/"): Promise<PreviewOpen> {
		if (!this.base) throw new RequestError(409, "previews_off", "This Yard has no preview domain set up (PREVIEW_URL).");
		const url = this.url(row, port, path);
		const { redirect, expiresAt } = await this.mintTicket(userId, url, row.id);
		return { url, redirect, expiresAt };
	}

	/** What the box listens on now, as the runner reads it; not running when the runner is away. */
	async listening(row: ContainerRow): Promise<{ running: boolean; ports: BoxPort[] }> {
		const ws = await this.deps.workspaces.where(row.workspaceId);
		if (!ws?.runnerId || row.closedAt || !this.deps.links.isOnline(ws.runnerId)) return { running: false, ports: [] };
		return this.deps.links.call(ws.runnerId, "preview.ports", { workspaceId: row.workspaceId, container: row.slug }, { timeoutMs: 20_000 }).catch((err) => {
			if ((err as { code?: string }).code === "unknown_method") throw new RequestError(409, "runner_outdated", "This project's computer is too old for previews: update it (yard update on its machine).");
			throw err;
		});
	}

	/**
	 * What the project's box listens on, each port with its private address, its published one and the addresses the
	 * publish dialog proposes; and whether (and where) the caller can publish (docs/previews.md, Publishing a port).
	 */
	async ports(row: ContainerRow, canEdit: boolean): Promise<PreviewPorts> {
		const published = this.deps.publishedPorts;
		const ws = await this.deps.workspaces.where(row.workspaceId);
		const place = ws ? await published.place(ws, canEdit) : null;
		const publishing = place?.options ?? { possible: false, reason: "no_hosting_runner" as const, message: "This project has no computer.", runner: null };
		const res = await this.listening(row);
		const rows = await published.rows(row.id);
		const live = rows.filter((r) => r.publishedAt);
		const ports = await Promise.all(
			res.ports.map(async (p) => {
				const mine = rows.find((r) => r.port === p.port);
				return { ...p, url: this.url(row, p.port), published: mine?.publishedAt ? await published.dto(mine) : null, proposals: place && ws && place.options.runner ? await published.proposals(row, p.port, place, ws, mine) : [] };
			}),
		);
		const quiet = await Promise.all(live.filter((r) => !res.ports.some((p) => p.port === r.port)).map((r) => published.dto(r)));
		return { enabled: this.enabled, running: res.running, ports, publishing, published: quiet };
	}

	// ---- serving ----

	/** A request for a preview host. Undefined when it became a WebSocket. */
	async fetch(req: Request, srv: Server<WsData>): Promise<Response | undefined> {
		// Dev servers hold requests open (event streams, long polls): the server's idle timeout must not cut them.
		srv.timeout(req, 0);
		const url = new URL(req.url);
		const hostHeader = (req.headers.get("host") ?? url.host).toLowerCase();
		const found = await this.target(hostHeader);
		if (!found) return plain(404, "There is no preview at this address.");
		const { row, port, host } = found;

		if (url.pathname === HOSTED_AUTH_PATH) {
			const claims = this.verify(url.searchParams.get("ticket"), host);
			if (!claims || !(await this.allowed(claims.sub, row))) return page("This link has expired", "Open the preview again from Yard.", 403);
			const secure = this.base!.scheme === "https" || host.endsWith(".localhost");
			const session = this.sign({ h: host, sub: claims.sub, exp: Date.now() + SESSION_MS });
			// Host-only (no Domain): a sibling preview's cookie opens nothing here. SameSite=None and Partitioned so the
			// project view can show the preview in a frame on Yard's own page.
			const cookie = `${PREVIEW_COOKIE}=${session}; Path=/; Max-Age=${Math.floor(SESSION_MS / 1000)}; HttpOnly; ${secure ? "Secure; SameSite=None; Partitioned" : "SameSite=Lax"}`;
			return new Response(null, { status: 302, headers: { location: sameHostPath(url.searchParams.get("next")), "set-cookie": cookie, "cache-control": "no-store", "x-robots-tag": "noindex" } });
		}

		const claims = this.verify(req.headers.get(HOSTED_TICKET_HEADER), host) ?? this.verify(cookieValue(req.headers.get("cookie"), PREVIEW_COOKIE), host);
		if (!claims || !(await this.allowed(claims.sub, row))) {
			const navigation = req.method === "GET" && (req.headers.get("sec-fetch-mode") === "navigate" || (req.headers.get("accept") ?? "").includes("text/html"));
			if (!navigation) return plain(401, "Sign in to Yard to open this preview.");
			// In a frame the sign-in cannot happen (and a blocked cookie would send it round in circles): say so instead.
			if (req.headers.get("sec-fetch-dest") === "iframe") return page("Open this preview in a tab", "This browser did not keep the preview's sign-in inside the frame. Use “Open in a new tab” in Yard.", 401);
			const back = `${this.base!.scheme}://${hostHeader}${url.pathname}${url.search}`;
			return new Response(null, { status: 302, headers: { location: `${this.deps.env.PUBLIC_WEB_URL}/open-app?url=${encodeURIComponent(back)}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
		}

		const ws = await this.deps.workspaces.where(row.workspaceId);
		if (!ws?.runnerId || row.closedAt) return page("Nothing runs here", "This project is closed, so its box is not running.", 502);
		let stream: RunnerStreamHandle;
		try {
			stream = await this.deps.links.openStream(ws.runnerId, "preview.open", { workspaceId: row.workspaceId, container: row.slug, port });
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "runner_offline") return page("The computer is offline", "The machine this project runs on is not connected to Yard right now.", 502);
			if (code === "runner_elsewhere") return page("Try again", "This preview is served by another Yard process right now. Reload the page.", 503);
			if (code === "unknown_method") return page("Update the computer", "The computer this project runs on has a version of Yard too old for previews.", 502);
			return page("The preview did not open", "The computer refused it. Try again in a moment.", 502);
		}
		const open: TunnelFrame = { type: "open", stream: S, host, method: req.method, path: `${url.pathname}${url.search}`, headers: this.forwardHeaders(req), remoteAddr: srv.requestIP(req)?.address ?? "" };
		if (req.headers.get("upgrade")?.toLowerCase() === "websocket") return this.socket(req, srv, stream, { ...open, method: "GET", websocket: true }, { userId: claims.sub, workspaceId: row.workspaceId });
		return this.request(req, stream, open);
	}

	/** The visitor's headers for the server: without hop-by-hop ones, Yard's cookies or the ticket. */
	private forwardHeaders(req: Request): [string, string][] {
		const drop = new Set([...HOP_HEADERS, "host", HOSTED_TICKET_HEADER, "cookie", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip"]);
		const pairs = headerPairs(req.headers, drop);
		const cookie = withoutYardCookies(req.headers.get("cookie"));
		if (cookie) pairs.push(["cookie", cookie]);
		if (req.headers.get("sec-websocket-protocol")) pairs.push(["sec-websocket-protocol", req.headers.get("sec-websocket-protocol")!]);
		pairs.push(["x-forwarded-proto", this.base!.scheme]);
		return pairs;
	}

	/** What goes back: never one of Yard's cookies, never indexed. */
	private responseHeaders(pairs: [string, string][]): Headers {
		const headers = new Headers();
		for (const [name, value] of pairs) {
			const n = name.toLowerCase();
			if (HOP_HEADERS.has(n) || n === HOSTED_TICKET_HEADER) continue;
			if (n === "set-cookie" && YARD_COOKIES.has(value.split("=")[0]!.trim())) continue;
			headers.append(name, value);
		}
		headers.set("x-robots-tag", "noindex");
		return headers;
	}

	private parse(chunk: unknown): TunnelFrame | null {
		const parsed = TunnelFrame.safeParse(chunk);
		return parsed.success ? parsed.data : null;
	}

	private async request(req: Request, stream: RunnerStreamHandle, open: TunnelFrame): Promise<Response> {
		const send = (frame: TunnelFrame) => stream.write(frame);
		const out = new OutBody(send, S);
		let body: InBody | null = null;
		let ended = false;
		let settle: ((frame: Extract<TunnelFrame, { type: "response" }> | Error) => void) | null = null;
		const answer = new Promise<Extract<TunnelFrame, { type: "response" }> | Error>((resolve) => (settle = resolve));
		stream.onData((chunk) => {
			const frame = this.parse(chunk);
			if (!frame) return;
			switch (frame.type) {
				case "response":
					body = new InBody(send, S);
					return settle?.(frame);
				case "data":
					return body?.push(frame.data);
				case "end":
					ended = true;
					body?.end();
					return stream.close();
				case "window":
					return out.grant(frame.bytes);
				case "reset":
					body?.error(frame.reason ?? "reset");
					out.abort();
					return settle?.(new Error(frame.reason ?? "reset"));
				default:
					return;
			}
		});
		stream.onEnd(() => {
			// The runner or its link went away before the whole answer came: the visitor sees it broke off, not a short page.
			if (!ended) body?.error("the answer broke off");
			out.abort();
			settle?.(new Error("closed"));
		});
		req.signal.addEventListener("abort", () => {
			send({ type: "reset", stream: S, reason: "the visitor went away" });
			stream.close();
		});
		send(open);
		void out.pump(req.method === "GET" || req.method === "HEAD" ? null : req.body, MAX_BODY_BYTES).catch((err) => {
			send({ type: "reset", stream: S, reason: err instanceof BodyTooLarge ? "request body too large" : "request body failed" });
			settle?.(new Error(err instanceof BodyTooLarge ? "too_large" : "reset"));
		});
		let timer: ReturnType<typeof setTimeout> | null = null;
		const result = await Promise.race([answer, new Promise<Error>((resolve) => (timer = setTimeout(() => resolve(new Error("timeout")), RESPONSE_TIMEOUT_MS)))]);
		if (timer) clearTimeout(timer);
		if (result instanceof Error) {
			stream.close();
			if (result.message === "too_large") return plain(413, "The request body is too large.");
			return page("The server did not answer", result.message === "timeout" ? "It took longer than a minute to answer." : "The connection to it broke off.", 502);
		}
		const status = result.status;
		const readable = (body as InBody | null)?.readable ?? null;
		return new Response(req.method === "HEAD" || [204, 304].includes(status) ? null : readable, { status, headers: this.responseHeaders(result.headers) });
	}

	private async socket(req: Request, srv: Server<WsData>, stream: RunnerStreamHandle, open: TunnelFrame, who: { userId: string; workspaceId: string }): Promise<Response | undefined> {
		const data: SocketData = { stream, pending: [], ws: null, ...who };
		let settle: ((frame: Extract<TunnelFrame, { type: "response" | "ws.open" }> | null) => void) | null = null;
		const answer = new Promise<Extract<TunnelFrame, { type: "response" | "ws.open" }> | null>((resolve) => (settle = resolve));
		stream.onData((chunk) => {
			const frame = this.parse(chunk);
			if (!frame) return;
			if (frame.type === "response" || frame.type === "ws.open") return settle?.(frame);
			if (frame.type === "reset") return settle?.(null), data.ws?.close(1011, "the server went away");
			// A server speaks first (Vite says "connected" at once): keep what comes before the visitor's socket is open.
			if (!data.ws) return void data.pending.push(frame);
			this.toVisitor(data, frame);
		});
		stream.onEnd(() => {
			settle?.(null);
			data.ws?.close(1001, "the server went away");
		});
		stream.write(open);
		const frame = await Promise.race([answer, Bun.sleep(RESPONSE_TIMEOUT_MS).then(() => null)]);
		if (!frame) {
			stream.close();
			return plain(502, "The server did not answer.");
		}
		if (frame.type === "response") {
			stream.close();
			return new Response(null, { status: frame.status, headers: this.responseHeaders(frame.headers) });
		}
		const headers: Record<string, string> = { "x-robots-tag": "noindex" };
		if (frame.protocol) headers["sec-websocket-protocol"] = frame.protocol;
		if (srv.upgrade(req, { data: { route: this.route as WsRoute<unknown>, data }, headers })) return undefined;
		stream.write({ type: "ws.close", stream: S, code: 1000 } satisfies TunnelFrame);
		stream.close();
		return plain(400, "Expected a WebSocket.");
	}

	private toVisitor(data: SocketData, frame: TunnelFrame): void {
		const ws = data.ws;
		if (!ws) return;
		if (frame.type === "ws.frame") {
			const bytes = Buffer.from(frame.data, "base64");
			ws.send(frame.binary ? bytes : bytes.toString("utf8"));
		} else if (frame.type === "ws.close") {
			ws.close(frame.code && (frame.code === 1000 || frame.code >= 3000) ? frame.code : 1000, frame.reason);
		}
	}
}
