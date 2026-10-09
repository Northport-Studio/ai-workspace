/**
 * Forward-auth for `team` hosts (docs/hosting.md, "Who can open an app").
 * Traefik asks the daemon before each request to a `team` host; the daemon
 * answers 200 (let it through) or a response Traefik hands the visitor.
 *
 * A visitor passes with:
 * - the host-only cookie `HOSTED_COOKIE`: a random session id this process
 *   keeps in memory with its host and expiry (a cookie for one app grants
 *   nothing on another, and a runner restart signs everyone out);
 * - the ticket header `HOSTED_TICKET_HEADER` (the box's `yard-shot`), checked
 *   with the API (`auth.check`) and cached until it expires;
 * - `HOSTED_AUTH_PATH?ticket=…&next=…` on the app's host: the ticket is
 *   checked the same way, turned into the cookie, and the browser is sent on
 *   to `next` on the same host.
 *
 * Anything else, including a failed check or too many checks from one
 * address, gets the same answer: a redirect to Yard's `/open-app`, which
 * signs the visitor in and comes back with a ticket.
 */
import { HOSTED_AUTH_PATH, HOSTED_COOKIE, HOSTED_TICKET_HEADER } from "@yard/shared/protocol";

export type TicketCheck = (ticket: string, host: string) => Promise<{ ok: boolean; userId: string | null; expiresAt: number | null }>;

export interface AuthOptions {
	check: TicketCheck;
	webUrl: string;
	/** Cookies get `Secure` unless hosting serves this host over plain http. */
	secure: boolean | ((host: string) => boolean);
	/** How the visitor reached the app (`https` behind a proxy that terminates TLS, and through the edge). */
	scheme: "http" | "https" | ((host: string) => "http" | "https");
	now?: () => number;
	/** API checks per address per minute. */
	checksPerMinute?: number;
}

/** A session lasts at most this long, whatever the ticket says. */
const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
const NEGATIVE_CACHE_MS = 10_000;
const MAX_SESSIONS = 50_000;

/** Ticket expiries may come in seconds or milliseconds. */
const toMs = (t: number | null, now: number) => (t === null ? now + MAX_SESSION_MS : t < 1e12 ? t * 1000 : t);

export class ForwardAuth {
	private readonly sessions = new Map<string, { host: string; expiresAt: number }>();
	private readonly cache = new Map<string, { ok: boolean; expiresAt: number }>();
	private readonly hits = new Map<string, { windowStart: number; count: number }>();
	private readonly now: () => number;

	constructor(private readonly options: AuthOptions) {
		this.now = options.now ?? Date.now;
	}

	private refuse(host: string, uri: string): Response {
		const scheme = typeof this.options.scheme === "function" ? this.options.scheme(host) : this.options.scheme;
		const original = `${scheme}://${host}${uri.startsWith("/") ? uri : "/"}`;
		const to = new URL("/open-app", this.options.webUrl);
		to.searchParams.set("url", original);
		return new Response(null, { status: 302, headers: { location: to.toString(), "cache-control": "no-store" } });
	}

	private limited(ip: string): boolean {
		const now = this.now();
		const limit = this.options.checksPerMinute ?? 30;
		const entry = this.hits.get(ip);
		if (!entry || now - entry.windowStart > 60_000) {
			if (this.hits.size > 10_000) this.hits.clear();
			this.hits.set(ip, { windowStart: now, count: 1 });
			return false;
		}
		entry.count++;
		return entry.count > limit;
	}

	/** A ticket good for this host, from the cache or the API. */
	private async ticketOk(ticket: string, host: string, ip: string): Promise<{ ok: boolean; expiresAt: number }> {
		const now = this.now();
		const key = `${host}\n${ticket}`;
		const cached = this.cache.get(key);
		if (cached && cached.expiresAt > now) return cached;
		if (this.limited(ip)) return { ok: false, expiresAt: 0 };
		let answer = { ok: false, expiresAt: now + NEGATIVE_CACHE_MS };
		try {
			const r = await this.options.check(ticket, host);
			if (r.ok) answer = { ok: true, expiresAt: Math.min(toMs(r.expiresAt, now), now + MAX_SESSION_MS) };
		} catch {
			// The API is unreachable: refuse, and do not remember it.
			return { ok: false, expiresAt: 0 };
		}
		if (this.cache.size > MAX_SESSIONS) this.cache.clear();
		this.cache.set(key, answer);
		return answer;
	}

	private cookieSession(cookieHeader: string | null, host: string): boolean {
		if (!cookieHeader) return false;
		for (const part of cookieHeader.split(";")) {
			const [name, ...rest] = part.trim().split("=");
			if (name !== HOSTED_COOKIE) continue;
			const s = this.sessions.get(rest.join("="));
			if (s && s.host === host && s.expiresAt > this.now()) return true;
		}
		return false;
	}

	/** Handles one forward-auth request from the proxy. */
	async handle(req: Request): Promise<Response> {
		const host = (req.headers.get("x-forwarded-host") ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");
		const uri = req.headers.get("x-forwarded-uri") ?? "/";
		const forwardedFor = (req.headers.get("x-forwarded-for") ?? "").split(",");
		const ip = forwardedFor[forwardedFor.length - 1]!.trim() || "unknown";
		if (!host) return this.refuse("invalid", "/");

		const path = uri.split("?")[0]!;
		if (path === HOSTED_AUTH_PATH) {
			const params = new URL(uri, "http://x").searchParams;
			const ticket = params.get("ticket") ?? "";
			const next = sameHostPath(params.get("next"), host);
			const r = ticket ? await this.ticketOk(ticket, host, ip) : { ok: false, expiresAt: 0 };
			if (!r.ok) return this.refuse(host, next);
			const sid = randomId();
			if (this.sessions.size > MAX_SESSIONS) this.prune();
			this.sessions.set(sid, { host, expiresAt: r.expiresAt });
			const maxAge = Math.max(1, Math.floor((r.expiresAt - this.now()) / 1000));
			const secure = typeof this.options.secure === "function" ? this.options.secure(host) : this.options.secure;
			const cookie = `${HOSTED_COOKIE}=${sid}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
			return new Response(null, { status: 302, headers: { location: next, "set-cookie": cookie, "cache-control": "no-store" } });
		}
		if (this.cookieSession(req.headers.get("cookie"), host)) return new Response(null, { status: 200 });
		const ticket = req.headers.get(HOSTED_TICKET_HEADER);
		if (ticket && (await this.ticketOk(ticket, host, ip)).ok) return new Response(null, { status: 200 });
		return this.refuse(host, uri);
	}

	private prune(): void {
		const now = this.now();
		for (const [k, s] of this.sessions) if (s.expiresAt <= now) this.sessions.delete(k);
	}
}

/** `next` as a path on the same host; anything pointing elsewhere becomes `/`. */
export function sameHostPath(next: string | null, host: string): string {
	if (!next) return "/";
	try {
		const base = `https://${host}`;
		const u = new URL(next, base);
		if (u.host !== host || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
		return `${u.pathname}${u.search}${u.hash}`;
	} catch {
		return "/";
	}
}

function randomId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return Buffer.from(bytes).toString("base64url");
}

/** The web app's URL from the API's: `https://api.example.com` → `https://example.com`. */
export function defaultWebUrl(apiUrl: string): string {
	try {
		const u = new URL(apiUrl);
		if (u.hostname.startsWith("api.")) u.hostname = u.hostname.slice(4);
		return u.origin;
	} catch {
		return apiUrl;
	}
}
