/**
 * The pages host (docs/public/features/pages.md, docs/previews.md → Pages): a project's pages, served on an origin of
 * their own, `pages-<slug>-<project id>.<preview domain>`, by the API process itself, as port previews are. The page
 * is read from the project's runner (`pages.read`), as it is now (`/pages/…`) or at a version (`/v/<sha>/pages/…`), so
 * the files beside it resolve at the same version.
 *
 * Sign-in is a preview's: the web app asks for a ticket (HMAC, five minutes, one host), `/__yard/auth` turns it into a
 * host-only cookie, and every request checks the person's standing again (cached for half a minute). A ticket is for
 * the whole project (someone who can see the workspace) or for one page reached by its link (one of the people it was
 * shared with): then only that page, the files beside it that are not pages, and the version its link shows.
 *
 * What goes out: the page's inline scripts run, nothing can be fetched from anywhere else (`connect-src 'none'`, no
 * other origin in any directive), it can only be framed by Yard's web app, and Yard's cookies never reach it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isPageAssetPath, isPagePath, mimeFor, pageFormat, RequestError } from "@yard/shared";
import { HOSTED_AUTH_PATH, HOSTED_TICKET_HEADER } from "@yard/shared/protocol";
import MarkdownIt from "markdown-it";
import { and, eq } from "drizzle-orm";
import { page as pageTable } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { readingStylesheet } from "../doc-share/page.ts";
import { escapeHtml as esc } from "../email-layout.ts";
import type { ContainerRow } from "../containers.ts";
import { previewBase } from "../previews.ts";
import { linkPageStanding, type PageRow, projectPageStanding } from "./access.ts";
import { pageScript } from "./page-script.ts";

export const PAGE_COOKIE = "__yard_page";
export const PAGE_SCRIPT_PATH = "/__yard/page.js";
const TICKET_MS = 5 * 60_000;
const SESSION_MS = 12 * 60 * 60_000;
const ACCESS_CACHE_MS = 30_000;
const LABEL = /^pages-(?:[a-z0-9-]*-)?([0-9a-z]{26})$/;
const SHA = /^[0-9a-f]{7,64}$/;

/** What a ticket and the cookie say: the host, the person, until when, and for what (`project`, or a page's id with the version its link shows). */
interface Claims {
	h: string;
	sub: string;
	exp: number;
	s: string;
	v?: string | null;
}

const b64u = (b: Buffer) => b.toString("base64url");

/** The host's label: `pages-`, the project's slug (cut, for people to read) and its id (what it is looked up by). */
export function pagesLabel(row: Pick<ContainerRow, "id" | "slug">): string {
	const slug = row.slug.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30).replace(/^-+|-+$/g, "");
	return ["pages", slug, row.id.replace(/^ctr_/, "")].filter(Boolean).join("-");
}

/** The path of a page or a file beside it on the host: `/pages/…`, or `/v/<sha>/pages/…` at a version. */
export function pageHostPath(path: string, sha?: string | null): string {
	const encoded = path.split("/").map(encodeURIComponent).join("/");
	return sha ? `/v/${sha}/${encoded}` : `/${encoded}`;
}

/** A request's path read back: the file under `pages/` and the version, or null for anything else. */
export function parsePageHostPath(pathname: string): { path: string; sha: string | null } | null {
	let parts: string[];
	try {
		parts = pathname.split("/").slice(1).map(decodeURIComponent);
	} catch {
		return null;
	}
	let sha: string | null = null;
	if (parts[0] === "v") {
		if (!parts[1] || !SHA.test(parts[1])) return null;
		sha = parts[1];
		parts = parts.slice(2);
	}
	const path = parts.join("/");
	return isPageAssetPath(path) ? { path, sha } : null;
}

/** What every answer of the host carries; `webOrigin` is the only page that may frame it. */
export function pageHeaders(webOrigin: string): Record<string, string> {
	return {
		"content-security-policy": `default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' data: blob:; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; frame-ancestors ${webOrigin}`,
		"x-content-type-options": "nosniff",
		"referrer-policy": "no-referrer",
		"cross-origin-opener-policy": "same-origin",
		"x-robots-tag": "noindex",
	};
}

/** HTML with Yard's script added: before `</body>` when there is one, else at the end. */
export function withPageScript(html: string): string {
	const tag = `<script src="${PAGE_SCRIPT_PATH}" defer></script>`;
	const at = html.search(/<\/body\s*>/i);
	return at === -1 ? `${html}\n${tag}` : `${html.slice(0, at)}${tag}${html.slice(at)}`;
}

/** What a page's own files are served as: its stylesheets, scripts and fonts too, beyond a workspace file's types. */
const ASSET_TYPES: Record<string, string> = { css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", ico: "image/x-icon" };
export const assetType = (path: string): string => ASSET_TYPES[path.toLowerCase().split(".").pop() ?? ""] ?? mimeFor(path);

let markdown: MarkdownIt | null = null;

/** A Markdown page as HTML, with the reading styles of a shared doc; raw HTML in it is shown as text. */
export function markdownPage(path: string, text: string): string {
	markdown ??= (() => {
		const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
		md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
			tokens[i]!.attrSet("rel", "noopener noreferrer nofollow");
			return self.renderToken(tokens, i, options);
		};
		return md;
	})();
	const title = path.split("/").pop() ?? path;
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title><style>${readingStylesheet()}</style></head><body><div class="wrap"><article class="doc">${markdown.render(text)}</article></div></body></html>`;
}

function cookieValue(header: string | null, name: string): string | null {
	for (const part of (header ?? "").split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === name) return v.join("=");
	}
	return null;
}

const message = (title: string, body: string, status: number, headers: Record<string, string>) =>
	new Response(
		`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><body style="font:15px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:20px">${esc(title)}</h1><p>${esc(body)}</p></main>`,
		{ status, headers: { ...headers, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
	);

export class PageHost {
	readonly base: ReturnType<typeof previewBase>;
	private readonly key: Buffer;
	private readonly access = new Map<string, number>();
	private readonly webOrigin: string;

	constructor(
		private readonly deps: AppDeps,
		masterKey: Buffer,
	) {
		this.base = previewBase(deps.env);
		this.key = createHmac("sha256", masterKey).update("yard-pages:v1").digest();
		this.webOrigin = new URL(deps.env.PUBLIC_WEB_URL).origin;
		deps.terminalAccessChanged.push(async (change) => this.forget(change.workspaceId, change.userId));
	}

	/** Whoever lost access (to a workspace, or to a page of it) is checked again at their next request. */
	forget(workspaceId?: string, userId?: string): void {
		for (const key of [...this.access.keys()]) {
			const [user, , ws] = key.split(":");
			if ((userId && user === userId) || (workspaceId && ws === workspaceId) || (!userId && !workspaceId)) this.access.delete(key);
		}
	}

	get enabled(): boolean {
		return this.base !== null;
	}

	/** The host of a project's pages, or null without a preview domain. */
	host(row: Pick<ContainerRow, "id" | "slug">): string | null {
		return this.base ? `${pagesLabel(row)}.${this.base.domain}` : null;
	}

	url(row: Pick<ContainerRow, "id" | "slug">, path: string, sha?: string | null): string {
		const host = this.host(row);
		return host && this.base ? `${this.base.scheme}://${host}${this.base.port}${pageHostPath(path, sha)}` : "";
	}

	/** Whether a hostname is a pages host (checked before previews, which would take any label under the domain). */
	owns(hostname: string): boolean {
		if (!this.base) return false;
		const host = hostname.toLowerCase().replace(/:\d+$/, "");
		const suffix = `.${this.base.domain}`;
		if (!host.endsWith(suffix)) return false;
		const label = host.slice(0, -suffix.length);
		return !label.includes(".") && label.startsWith("pages-");
	}

	private async target(hostname: string): Promise<{ row: ContainerRow; host: string } | null> {
		if (!this.base || !this.owns(hostname)) return null;
		const host = hostname.toLowerCase().replace(/:\d+$/, "");
		const label = host.slice(0, -this.base.domain.length - 1);
		const m = LABEL.exec(label);
		if (!m) return null;
		const row = await this.deps.containers.byId(`ctr_${m[1]}`);
		if (!row || row.deletedAt || pagesLabel(row) !== label) return null;
		return { row, host };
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
			if (typeof claims.sub !== "string" || typeof claims.s !== "string" || typeof claims.exp !== "number" || claims.exp < Date.now() || claims.h !== host) return null;
			return claims;
		} catch {
			return null;
		}
	}

	private async pageRow(id: string): Promise<PageRow | null> {
		const [row] = await this.deps.db.select().from(pageTable).where(eq(pageTable.id, id));
		return row ?? null;
	}

	/** Whether the claims still open something: the person still sees the workspace, or still has the page's link. Cached briefly. */
	private async allowed(claims: Claims, row: ContainerRow): Promise<PageRow | "project" | null> {
		const key = `${claims.sub}:${claims.s}:${row.workspaceId}`;
		const cached = (this.access.get(key) ?? 0) > Date.now();
		if (claims.s === "project") {
			if (cached) return "project";
			const ok = !!(await projectPageStanding(this.deps.db, claims.sub, row.workspaceId));
			this.remember(key, ok);
			return ok ? "project" : null;
		}
		const found = await this.pageRow(claims.s);
		if (!found || found.containerId !== row.id) return null;
		// The link must still show the version the ticket was for: a re-pinned page needs a new ticket.
		if ((found.pinnedSha ?? null) !== (claims.v ?? null)) return null;
		if (cached) return found;
		const ok = !!(await linkPageStanding(this.deps.db, claims.sub, found));
		this.remember(key, ok);
		return ok ? found : null;
	}

	private remember(key: string, ok: boolean): void {
		if (ok) this.access.set(key, Date.now() + ACCESS_CACHE_MS);
		else this.access.delete(key);
		if (this.access.size > 10_000) this.access.clear();
	}

	/** A ticket for the project's pages host, for someone who can see the project. */
	async openForProject(userId: string, row: ContainerRow, path: string, sha?: string | null): Promise<{ url: string; redirect: string; expiresAt: string }> {
		if (!this.base) throw new RequestError(409, "pages_off", "This Yard has no preview domain set up (PREVIEW_URL), which pages are served on.");
		if (!(await projectPageStanding(this.deps.db, userId, row.workspaceId))) throw new RequestError(404, "not_found");
		return this.ticket(userId, row, { s: "project" }, pageHostPath(path, sha));
	}

	/** A ticket for one page reached by its link: that page, at the version its link shows. */
	async openForLink(userId: string, row: ContainerRow, found: PageRow): Promise<{ url: string; redirect: string; expiresAt: string }> {
		if (!this.base) throw new RequestError(409, "pages_off", "This Yard has no preview domain set up (PREVIEW_URL), which pages are served on.");
		if (!(await linkPageStanding(this.deps.db, userId, found))) throw new RequestError(404, "not_found");
		return this.ticket(userId, row, { s: found.id, v: found.pinnedSha ?? null }, pageHostPath(found.path, found.pinnedSha));
	}

	/**
	 * A ticket for an address on a pages host (the web app's `/open-app`, `yard app ticket`): the whole project for
	 * someone who can see it, else the page the address names when its link opens for them.
	 */
	async mintTicket(userId: string, rawUrl: string, onlyContainer?: string): Promise<{ redirect: string; ticket: string; expiresAt: string }> {
		let url: URL;
		try {
			url = new URL(rawUrl);
		} catch {
			throw new RequestError(400, "invalid_url", "Not a URL.");
		}
		const found = await this.target(url.hostname);
		if (!found || (onlyContainer && found.row.id !== onlyContainer)) throw new RequestError(404, "not_found", "There is no page of yours at this address.");
		const next = `${url.pathname}${url.search}` || "/";
		if (await projectPageStanding(this.deps.db, userId, found.row.workspaceId)) return this.ticket(userId, found.row, { s: "project" }, next);
		const asked = parsePageHostPath(url.pathname);
		const [row] = asked ? await this.deps.db.select().from(pageTable).where(and(eq(pageTable.containerId, found.row.id), eq(pageTable.path, asked.path))) : [];
		if (!row || onlyContainer || !(await linkPageStanding(this.deps.db, userId, row))) throw new RequestError(404, "not_found", "There is no page of yours at this address.");
		return this.ticket(userId, found.row, { s: row.id, v: row.pinnedSha ?? null }, pageHostPath(row.path, row.pinnedSha));
	}

	private ticket(userId: string, row: ContainerRow, scope: { s: string; v?: string | null }, next: string): { url: string; redirect: string; ticket: string; expiresAt: string } {
		const host = this.host(row)!;
		const exp = Date.now() + TICKET_MS;
		const ticket = this.sign({ h: host, sub: userId, exp, ...scope });
		const origin = `${this.base!.scheme}://${host}${this.base!.port}`;
		return { url: `${origin}${next}`, redirect: `${origin}${HOSTED_AUTH_PATH}?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(next)}`, ticket, expiresAt: new Date(exp).toISOString() };
	}

	// ---- serving ----

	async fetch(req: Request): Promise<Response> {
		const headers = pageHeaders(this.webOrigin);
		const url = new URL(req.url);
		const hostHeader = (req.headers.get("host") ?? url.host).toLowerCase();
		const found = await this.target(hostHeader);
		if (!found) return new Response("There is no page at this address.", { status: 404, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
		const { row, host } = found;
		if (req.method !== "GET" && req.method !== "HEAD") return new Response("Pages are read only.", { status: 405, headers: { ...headers, allow: "GET, HEAD" } });

		if (url.pathname === PAGE_SCRIPT_PATH) return new Response(pageScript(this.webOrigin), { headers: { ...headers, "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });

		if (url.pathname === HOSTED_AUTH_PATH) {
			const claims = this.verify(url.searchParams.get("ticket"), host);
			if (!claims || !(await this.allowed(claims, row))) return message("This link has expired", "Open the page again from Yard.", 403, headers);
			const secure = this.base!.scheme === "https" || host.endsWith(".localhost");
			const session = this.sign({ ...claims, exp: Date.now() + SESSION_MS });
			// Host-only, and usable in Yard's frame: SameSite=None and Partitioned, as a preview's.
			const cookie = `${PAGE_COOKIE}=${session}; Path=/; Max-Age=${Math.floor(SESSION_MS / 1000)}; HttpOnly; ${secure ? "Secure; SameSite=None; Partitioned" : "SameSite=Lax"}`;
			const next = url.searchParams.get("next");
			const location = next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
			return new Response(null, { status: 302, headers: { ...headers, location, "set-cookie": cookie, "cache-control": "no-store" } });
		}

		const claims = this.verify(req.headers.get(HOSTED_TICKET_HEADER), host) ?? this.verify(cookieValue(req.headers.get("cookie"), PAGE_COOKIE), host);
		const grant = claims ? await this.allowed(claims, row) : null;
		if (!claims || !grant) {
			const navigation = req.headers.get("sec-fetch-mode") === "navigate" || (req.headers.get("accept") ?? "").includes("text/html");
			if (!navigation) return new Response("Sign in to Yard to open this page.", { status: 401, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
			if (req.headers.get("sec-fetch-dest") === "iframe") return message("Open this page in a tab", "This browser did not keep the page's sign-in inside the frame. Use “Open” in Yard.", 401, headers);
			const back = `${this.base!.scheme}://${hostHeader}${url.pathname}${url.search}`;
			return new Response(null, { status: 302, headers: { ...headers, location: `${this.deps.env.PUBLIC_WEB_URL}/open-app?url=${encodeURIComponent(back)}`, "cache-control": "no-store" } });
		}

		const asked = parsePageHostPath(url.pathname);
		if (!asked) return message("Not found", "There is no page at this address.", 404, headers);
		if (grant !== "project") {
			// One page by its link: that page, and the files beside it that are not pages, at the version its link shows.
			if (isPagePath(asked.path) && asked.path !== grant.path) return message("Not found", "There is no page at this address.", 404, headers);
			if ((asked.sha ?? null) !== (grant.pinnedSha ?? null)) return message("Not found", "This link shows another version of the page.", 404, headers);
		}

		const ws = await this.deps.workspaces.where(row.workspaceId);
		if (!ws?.runnerId) return message("The runner is away", "The machine this project runs on is not connected to Yard right now.", 502, headers);
		let file: { exists: boolean; content: string; size: number };
		try {
			file = await this.deps.links.call(ws.runnerId, "pages.read", { root: { workspaceId: row.workspaceId, scope: "container", container: row.slug }, path: asked.path, ...(asked.sha ? { ref: asked.sha } : {}) }, { timeoutMs: 60_000 });
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "unknown_method") return message("Update the runner", "The machine this project runs on has a Yard runner too old for pages.", 502, headers);
			if (code === "runner_offline") return message("The runner is away", "The machine this project runs on is not connected to Yard right now.", 502, headers);
			return message("The page did not open", "The runner could not read it. Try again in a moment.", 502, headers);
		}
		if (!file.exists) return message("Not found", "There is no page at this address.", 404, headers);
		const bytes = Buffer.from(file.content, "base64");
		// A version never changes; the page as it is now is checked every time.
		const cache = asked.sha ? "private, max-age=31536000, immutable" : "no-cache";
		if (isPagePath(asked.path)) {
			const html = pageFormat(asked.path) === "markdown" ? markdownPage(asked.path, bytes.toString("utf8")) : bytes.toString("utf8");
			return new Response(req.method === "HEAD" ? null : withPageScript(html), { headers: { ...headers, "content-type": "text/html; charset=utf-8", "cache-control": cache } });
		}
		return new Response(req.method === "HEAD" ? null : bytes, { headers: { ...headers, "content-type": assetType(asked.path), "cache-control": cache } });
	}
}
