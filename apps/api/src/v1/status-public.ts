import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { PublicIncidentDetail, PublicStatusHistory, PublicStatusPage, StatusSubscribeBody, StatusSubscriptionAnswer, StatusSummary } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { statusPage } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireFeatureAt } from "../lib/features.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { pageCsp, renderHistoryPage, renderIncidentPage, renderMessagePage, renderStatusPage, type SubscribeNotice } from "../lib/status/page.ts";
import { buildAtomFeed, buildBadgeSvg, buildSummary } from "../lib/status/public-formats.ts";
import { clientIp } from "../middleware/auth.ts";

/**
 * What anyone may read about a published status page, without signing in (docs/public/features/status-pages.md):
 * the JSON the web app renders, `summary.json`, an Atom feed, a badge, and subscribing by email (double opt-in).
 * Unknown and unpublished pages are the same 404, drafts never appear, and nothing about the monitors behind a
 * component goes out beyond its name.
 *
 * The same pages are also served as plain HTML at `/status/<slug>` (outside `/v1` and the OpenAPI document), so
 * they read without JavaScript: `registerStatusHtmlRoutes`.
 */

const tags = ["status"];
const SlugParam = z.object({ slug: z.string().min(1).max(64) });
const TokenParam = z.object({ token: z.string().min(16).max(128) });

/** Per address: plenty for people and for a monitor polling `summary.json`, not for a scraper. */
const READ_LIMIT = { max: 300, windowMs: 60_000 };
const PUBLIC_CACHE = "public, max-age=30";

const page = createRoute({ method: "get", path: "/status/{slug}", tags, summary: "A published page: components with their state, open incidents, maintenance and 90 days of history", request: { params: SlugParam }, responses: { 200: jsonRes(PublicStatusPage), ...errorResponses } });
const history = createRoute({ method: "get", path: "/status/{slug}/history", tags, summary: "A published page's past incidents and maintenance", request: { params: SlugParam }, responses: { 200: jsonRes(PublicStatusHistory), ...errorResponses } });
const incidentRoute = createRoute({ method: "get", path: "/status/{slug}/incidents/{id}", tags, summary: "One published incident with its updates and published postmortem", request: { params: SlugParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(PublicIncidentDetail), ...errorResponses } });
const summary = createRoute({ method: "get", path: "/status/{slug}/summary.json", tags, summary: "A small machine-readable summary of a published page", request: { params: SlugParam }, responses: { 200: jsonRes(StatusSummary), ...errorResponses } });
const feed = createRoute({ method: "get", path: "/status/{slug}/feed.atom", tags, summary: "An Atom feed of a published page's incidents", request: { params: SlugParam }, responses: { 200: { description: "Atom feed", content: { "application/atom+xml": { schema: z.string() } } }, ...errorResponses } });
const badge = createRoute({ method: "get", path: "/status/{slug}/badge.svg", tags, summary: "An SVG badge with the page's overall state", request: { params: SlugParam }, responses: { 200: { description: "SVG badge", content: { "image/svg+xml": { schema: z.string() } } }, ...errorResponses } });
const subscribe = createRoute({ method: "post", path: "/status/{slug}/subscribe", tags, summary: "Subscribe an email address; a confirmation email is sent first", request: { params: SlugParam, body: jsonBody(StatusSubscribeBody) }, responses: { 200: jsonRes(StatusSubscriptionAnswer), ...errorResponses } });
const confirm = createRoute({ method: "get", path: "/status/confirm/{token}", tags, summary: "Confirm a subscription (the link in the confirmation email)", request: { params: TokenParam }, responses: { 200: jsonRes(StatusSubscriptionAnswer), ...errorResponses } });
const unsubscribe = createRoute({ method: "get", path: "/status/unsubscribe/{token}", tags, summary: "Unsubscribe (the link in every update email)", request: { params: TokenParam }, responses: { 200: jsonRes(StatusSubscriptionAnswer), ...errorResponses } });
const unsubscribeOneClick = createRoute({ method: "post", path: "/status/unsubscribe/{token}", tags, summary: "One-click unsubscribe from a mail client (List-Unsubscribe-Post)", request: { params: TokenParam }, responses: { 200: jsonRes(StatusSubscriptionAnswer), ...errorResponses } });

async function limitReads(c: Context<AppEnv>, deps: AppDeps): Promise<void> {
	await deps.limiter.hit(`status-read-ip:${clientIp(c)}`, READ_LIMIT);
}

/** A page whose workspace has Health checks off is not there (404 `feature_off`). The subscription links still work. */
async function requirePageOn(c: Context<AppEnv>, deps: AppDeps, slug: string): Promise<void> {
	const [row] = await deps.db.select({ orgId: statusPage.orgId, workspaceId: statusPage.workspaceId }).from(statusPage).where(eq(statusPage.slug, slug));
	if (row) await requireFeatureAt(c, "health", row);
}

export function registerStatusPublicRoutes(v1: App, deps: AppDeps): void {
	const status = () => deps.status;

	// The subscription links first: `confirm` and `unsubscribe` are reserved and never a page's slug.
	v1.openapi(confirm, async (c) => {
		await limitReads(c, deps);
		return c.json(await status().confirm(c.req.valid("param").token), 200);
	});

	v1.openapi(unsubscribe, async (c) => {
		await limitReads(c, deps);
		return c.json(await status().unsubscribe(c.req.valid("param").token), 200);
	});

	v1.openapi(unsubscribeOneClick, async (c) => {
		await limitReads(c, deps);
		return c.json(await status().unsubscribe(c.req.valid("param").token), 200);
	});

	v1.openapi(page, async (c) => {
		await limitReads(c, deps);
		await requirePageOn(c, deps, c.req.valid("param").slug);
		const data = await status().publicPage(c.req.valid("param").slug);
		c.header("Cache-Control", PUBLIC_CACHE);
		return c.json(data, 200);
	});

	v1.openapi(history, async (c) => {
		await limitReads(c, deps);
		await requirePageOn(c, deps, c.req.valid("param").slug);
		const data = await status().publicHistory(c.req.valid("param").slug);
		c.header("Cache-Control", PUBLIC_CACHE);
		return c.json(data, 200);
	});

	v1.openapi(incidentRoute, async (c) => {
		await limitReads(c, deps);
		const { slug, id } = c.req.valid("param");
		await requirePageOn(c, deps, slug);
		const data = await status().publicIncident(slug, id);
		c.header("Cache-Control", PUBLIC_CACHE);
		return c.json(data, 200);
	});

	v1.openapi(summary, async (c) => {
		await limitReads(c, deps);
		await requirePageOn(c, deps, c.req.valid("param").slug);
		const data = await status().publicPage(c.req.valid("param").slug);
		c.header("Cache-Control", PUBLIC_CACHE);
		return c.json(buildSummary(data, deps.env.PUBLIC_API_URL), 200);
	});

	v1.openapi(feed, async (c) => {
		await limitReads(c, deps);
		await requirePageOn(c, deps, c.req.valid("param").slug);
		const { page: row, incidents } = await status().feedIncidents(c.req.valid("param").slug);
		const xml = buildAtomFeed({ title: row.title, slug: row.slug, url: status().pageUrl(row.slug) }, incidents, { apiUrl: deps.env.PUBLIC_API_URL, generatedAt: new Date().toISOString() });
		return c.body(xml, 200, { "Content-Type": "application/atom+xml; charset=utf-8", "Cache-Control": PUBLIC_CACHE }) as never;
	});

	v1.openapi(badge, async (c) => {
		await limitReads(c, deps);
		await requirePageOn(c, deps, c.req.valid("param").slug);
		const data = await status().publicPage(c.req.valid("param").slug);
		return c.body(buildBadgeSvg(data.state), 200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=60", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" }) as never;
	});

	v1.openapi(subscribe, async (c) => {
		await requirePageOn(c, deps, c.req.valid("param").slug);
		return c.json(await status().subscribe(c.req.valid("param").slug, c.req.valid("json").email, clientIp(c)), 200);
	});
}

// ---------------------------------------------------------------------------
// The same pages as HTML, outside /v1
// ---------------------------------------------------------------------------

const EMAIL = z.email().max(254);

function html(c: Context<AppEnv>, body: string, status: 200 | 404 | 429 | 400 = 200, cache = PUBLIC_CACHE): Response {
	return c.body(body, status, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": pageCsp(), "Cache-Control": cache });
}

const notFoundPage = () => renderMessagePage({ title: "Not found", heading: "No status page here", text: "This page does not exist or is not published.", tone: "neutral" });

/** Answers a failed render with a page, never a JSON error. */
async function htmlOr(c: Context<AppEnv>, render: () => Promise<string>, cache = PUBLIC_CACHE): Promise<Response> {
	try {
		return html(c, await render(), 200, cache);
	} catch (err) {
		if (err instanceof RequestError && err.status === 404) return html(c, notFoundPage(), 404, "no-store");
		if (err instanceof RequestError && err.status === 429) return html(c, renderMessagePage({ title: "Too many requests", heading: "Too many requests", text: "Try again in a minute.", tone: "warn" }), 429, "no-store");
		throw err;
	}
}

const NOTICES: Record<string, SubscribeNotice> = {
	sent: { tone: "ok", text: "Check your inbox: we sent a link to confirm your subscription." },
	invalid_email: { tone: "danger", text: "That does not look like an email address." },
	rate_limited: { tone: "warn", text: "Too many attempts from here. Try again later." },
	subscriptions_off: { tone: "warn", text: "This page does not take subscriptions." },
};

export function registerStatusHtmlRoutes(app: App, deps: AppDeps): void {
	const status = () => deps.status;
	const limit = (c: Context<AppEnv>) => deps.limiter.hit(`status-read-ip:${clientIp(c)}`, READ_LIMIT);

	app.get("/status/confirm/:token", (c) =>
		htmlOr(
			c,
			async () => {
				await limit(c);
				try {
					const done = await status().confirm(c.req.param("token"));
					return renderMessagePage({ title: "Subscription confirmed", heading: `Subscribed to ${done.page.title}`, text: done.message, tone: "ok", link: { href: done.page.url, label: `Open ${done.page.title} status` } });
				} catch (err) {
					if (!(err instanceof RequestError) || err.status !== 404) throw err;
					return renderMessagePage({ title: "Link not valid", heading: "This link is not valid any more", text: err.message, tone: "warn" });
				}
			},
			"no-store",
		),
	);

	app.get("/status/unsubscribe/:token", (c) =>
		htmlOr(
			c,
			async () => {
				await limit(c);
				try {
					const done = await status().unsubscribe(c.req.param("token"));
					return renderMessagePage({ title: "Unsubscribed", heading: "You are unsubscribed", text: done.message, tone: "ok", link: { href: done.page.url, label: `Open ${done.page.title} status` } });
				} catch (err) {
					if (!(err instanceof RequestError) || err.status !== 404) throw err;
					return renderMessagePage({ title: "Not subscribed", heading: "Nothing to unsubscribe", text: "This address is not subscribed (any more).", tone: "neutral" });
				}
			},
			"no-store",
		),
	);

	app.get("/status/:slug", async (c) => {
		const notice = NOTICES[c.req.query("subscribe") ?? ""] ?? null;
		return htmlOr(
			c,
			async () => {
				await limit(c);
				await requirePageOn(c, deps, c.req.param("slug"));
				return renderStatusPage(await status().publicPage(c.req.param("slug")), notice);
			},
			notice ? "no-store" : PUBLIC_CACHE,
		);
	});

	app.get("/status/:slug/history", (c) =>
		htmlOr(c, async () => {
			await limit(c);
			await requirePageOn(c, deps, c.req.param("slug"));
			return renderHistoryPage(await status().publicHistory(c.req.param("slug")));
		}),
	);

	app.get("/status/:slug/incidents/:id", (c) =>
		htmlOr(c, async () => {
			await limit(c);
			await requirePageOn(c, deps, c.req.param("slug"));
			return renderIncidentPage(await status().publicIncident(c.req.param("slug"), c.req.param("id")));
		}),
	);

	/** The form on the page, for visitors without JavaScript: answers by sending them back to the page with a notice. */
	app.post("/status/:slug/subscribe", async (c) => {
		const slug = c.req.param("slug");
		const back = (code: string) => c.redirect(`/status/${encodeURIComponent(slug)}?subscribe=${code}#subscribe`, 303);
		const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
		const email = EMAIL.safeParse(typeof form.email === "string" ? form.email.trim() : "");
		if (!email.success) return back("invalid_email");
		try {
			await requirePageOn(c, deps, slug);
			await status().subscribe(slug, email.data, clientIp(c));
			return back("sent");
		} catch (err) {
			if (err instanceof RequestError && err.status === 404) return html(c, notFoundPage(), 404, "no-store");
			if (err instanceof RequestError && (err.code === "rate_limited" || err.code === "subscriptions_off")) return back(err.code);
			throw err;
		}
	});
}
