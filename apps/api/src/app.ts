import { OpenAPIHono } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import type { AuthContext } from "./auth/session.ts";
import type { AppDeps } from "./deps.ts";
import { sessionLoader } from "./middleware/auth.ts";
import { corsMiddleware } from "./middleware/cors.ts";
import { keepAlive } from "./middleware/keepalive.ts";
import { securityHeaders } from "./middleware/headers.ts";
import { originGuard } from "./middleware/origin-guard.ts";
import { requestLog } from "./middleware/request-log.ts";
import { installPs1, installSh, runnerCompose } from "./lib/install-scripts.ts";
import { featureGate } from "./lib/features.ts";
import { installV1Routes } from "./v1/index.ts";
import { registerDocShareHtmlRoutes } from "./v1/doc-shares.ts";
import { registerFeedbackFormHtmlRoutes } from "./v1/feedback-inbox.ts";
import { registerStatusHtmlRoutes } from "./v1/status-public.ts";
import { API_VERSION } from "./version.ts";

export interface AppEnv {
	Bindings: { ip?: string } | undefined;
	Variables: {
		deps: AppDeps;
		auth: AuthContext | null;
	};
}

export type App = OpenAPIHono<AppEnv>;

/** Validation failures from zod-openapi become the same `{ error, code }` shape as everything else. */
export const newRouter = () =>
	new OpenAPIHono<AppEnv>({
		defaultHook: (result, c) => {
			if (!result.success) {
				const issue = result.error.issues[0];
				const where = issue?.path.join(".");
				return c.json(
					{ error: issue ? `${where ? `${where}: ` : ""}${issue.message}` : "invalid request", code: "invalid_request" },
					400,
				);
			}
		},
	});

export const OPENAPI_INFO = {
	openapi: "3.1.0",
	info: { title: "Yard API", version: API_VERSION },
} as const;

export function createApp(deps: AppDeps): App {
	const app = newRouter();

	app.use("*", requestLog(deps.env));
	app.use("*", securityHeaders(deps.env));
	app.use("*", corsMiddleware(deps.env));
	// Long git and transfer requests answer at once and stay alive through proxies; they run through the app again.
	app.use("*", keepAlive((req, env: Parameters<typeof app.fetch>[1]) => app.fetch(req, env)));
	app.use("*", async (c, next) => {
		c.set("deps", deps);
		await next();
	});
	app.use("*", originGuard(deps.env));
	app.use("*", sessionLoader(deps));
	// A route of one of Yard's features whose mod is off where its rows are answers 404 (`lib/features.ts`).
	app.use("/v1/*", featureGate());

	app.get("/health", (c) => c.json({ ok: true, version: API_VERSION, time: new Date().toISOString() }));
	// `curl -fsSL <api>/install.sh | sh -s -- --token <token>`: the public runner installers (docs/runner.md).
	app.get("/install.sh", (c) => {
		c.header("Cache-Control", "public, max-age=300");
		return c.text(installSh(deps.env.PUBLIC_API_URL));
	});
	app.get("/install.ps1", (c) => {
		c.header("Cache-Control", "public, max-age=300");
		return c.text(installPs1(deps.env.PUBLIC_API_URL));
	});
	// The same runner as one container, for hosts that deploy a compose file.
	app.get("/runner-compose.yml", (c) => {
		c.header("Cache-Control", "public, max-age=300");
		c.header("Content-Type", "text/yaml; charset=utf-8");
		return c.body(runnerCompose(deps.env.PUBLIC_API_URL));
	});

	// Several API processes: another process calls a runner this one holds. Signed with the shared internal key.
	app.post("/internal/runner-call", async (c) => {
		const { cluster, links } = deps;
		const raw = await c.req.text();
		if (!cluster.enabled || !cluster.verify(raw, c.req.header("x-yard-internal"))) return c.json({ ok: false, code: "forbidden", message: "not an internal call" }, 403);
		const { runnerId, method, params, timeoutMs } = JSON.parse(raw) as { runnerId: string; method: string; params: unknown; timeoutMs: number };
		if (!links.isLocal(runnerId)) return c.json({ ok: false, code: "runner_offline", message: "The runner is not connected to this process any more." }, 200);
		try {
			const result = await links.call(runnerId, method as never, params as never, { timeoutMs });
			return c.json({ ok: true, result }, 200);
		} catch (err) {
			const code = (err as { code?: string }).code ?? "runner_error";
			return c.json({ ok: false, code, message: err instanceof Error ? err.message : String(err) }, 200);
		}
	});

	const v1 = newRouter();
	installV1Routes(v1, deps);
	app.route("/v1", v1);
	// Public status pages as plain HTML, readable without JavaScript (docs/public/features/status-pages.md).
	registerStatusHtmlRoutes(app, deps);
	// A workspace's hosted feedback form (docs/public/features/feedback-inbox.md).
	registerFeedbackFormHtmlRoutes(app, deps);
	// Docs shared with a view-only link (docs/public/features/sharing-and-roles.md).
	registerDocShareHtmlRoutes(app, deps);

	app.doc31("/v1/openapi.json", OPENAPI_INFO);

	app.notFound((c) => c.json({ error: "not found", code: "not_found" }, 404));
	app.onError((err, c) => {
		if (err instanceof RequestError) {
			// What a runner or a service failed to do is in the logs too: the browser may never see the answer.
			if (err.status >= 500) console.warn(JSON.stringify({ tag: "request_failed", path: new URL(c.req.url).pathname, status: err.status, code: err.code, error: err.message.slice(0, 400) }));
			return c.json({ error: err.message, code: err.code, ...err.extra }, err.status as 400);
		}
		console.error(JSON.stringify({ tag: "unhandled", path: new URL(c.req.url).pathname, error: String(err), stack: (err as Error).stack }));
		return c.json({ error: "internal error", code: "internal" }, 500);
	});

	return app;
}
