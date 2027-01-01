import type { RouteConfig } from "@hono/zod-openapi";
import type { App } from "../app.ts";

/**
 * The `/v1/workspaces/{ws}/…` routes the new apps call, also served as `/v1/projects/{ws}/…` (plan D, DM7): the same
 * route config and handler under the project name, so a project's id or key opens both. Everything else stays on
 * `/v1/workspaces/…` until DM44 moves it:
 *
 * - API-key rules in `lib/api-keys.ts` name `/v1/workspaces/*` paths (`share`, `docs/*\/share`, `agent-accounts`,
 *   `mods/*\/oauth`): an alias there would let a key past them, so those are never listed here.
 * - Routes outside the OpenAPI document (`/file`, `/uploads/{id}/content`, `/conflicts/{id}/file`) are plain Hono
 *   routes and keep their one path.
 * - The old apps' routes (canvas, sheets, tasks, monitors, actions …) are left for the release that drops them.
 */
export const PROJECT_ALIASED = ["archive", "logo", "repos", "github/peek", "fs", "git", "code", "chats"] as const;

const WORKSPACE_PATH = /^(\/v1)?\/workspaces\/\{ws\}\/(.+)$/;

/** The `/projects/{ws}/…` alias of a `/workspaces/{ws}/…` path (with or without `/v1`), or null when it has none. */
export function projectAliasOf(path: string): string | null {
	const m = WORKSPACE_PATH.exec(path);
	if (!m) return null;
	const rest = m[2]!;
	if (!PROJECT_ALIASED.some((p) => rest === p || rest.startsWith(`${p}/`))) return null;
	return `${m[1] ?? ""}/projects/{ws}/${rest}`;
}

/**
 * Makes `v1.openapi(route, handler)` also register the route's alias, when it has one. Called before any route is
 * registered, so the route files need not know about it.
 */
export function serveProjectAliases(v1: App): void {
	const register = v1.openapi.bind(v1) as (route: RouteConfig, ...rest: unknown[]) => App;
	const withAlias = (route: RouteConfig, ...rest: unknown[]): App => {
		register(route, ...rest);
		const path = projectAliasOf(route.path);
		if (path) register({ ...route, path, description: [route.description, `The same as \`${route.method.toUpperCase()} /v1${route.path}\`.`].filter(Boolean).join("\n\n") }, ...rest);
		return v1;
	};
	(v1 as unknown as { openapi: typeof withAlias }).openapi = withAlias;
}
