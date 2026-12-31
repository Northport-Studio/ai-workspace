import { createRoute } from "@hono/zod-openapi";
import { accessChanged } from "../lib/access-changed.ts";
import { ErrorBody, RequestError } from "@yard/shared";
import { MIN_RUNNER_VERSION } from "../ws/runner-link.ts";
import { Ok } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { apiKey } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["cli"];

const logout = createRoute({ method: "post", path: "/cli/logout", tags, summary: "Revoke the API key this request is made with (yard logout)", responses: { 200: jsonRes(Ok), ...errorResponses } });

/**
 * `yard login` of a CLI older than 0.56 (the desktop app 0.1.0–0.1.2 too) started and polled a device sign-in here.
 * That sign-in is gone (it is `yard connect` now, `/v1/connect/*`), and those versions are older than the oldest runner
 * supported, so both answer 410 with what to do instead of a bare 404.
 */
const OLD_LOGIN = `This version of yard is too old to sign in. Update it to ${MIN_RUNNER_VERSION} or newer (yard update), then run yard connect.`;
const oldLoginStart = createRoute({ method: "post", path: "/cli/login/start", tags, summary: "Old CLIs' yard login: answers 410, update and use yard connect", responses: { 410: jsonRes(ErrorBody, "Gone") } });
const oldLoginPoll = createRoute({ method: "post", path: "/cli/login/poll", tags, summary: "Old CLIs' yard login poll: answers 410, update and use yard connect", responses: { 410: jsonRes(ErrorBody, "Gone") } });

/** `yard logout`. Signing in is `yard connect` (`/v1/connect/*`). */
export function registerCliLoginRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	for (const route of [oldLoginStart, oldLoginPoll]) v1.openapi(route, (c) => c.json({ error: OLD_LOGIN, code: "cli_outdated" }, 410));

	v1.openapi(logout, async (c) => {
		const auth = requireAuth(c);
		if (!auth.apiKey) throw new RequestError(400, "invalid_request", "Sign out of the app from the app; this signs out the CLI's API key.");
		await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, auth.apiKey.id));
		accessChanged(deps.broker, { userId: auth.user.id });
		return c.json({ ok: true as const }, 200);
	});
}
