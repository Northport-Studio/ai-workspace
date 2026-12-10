/**
 * Signing in again after a change of a mod (`lib/mods/reauth.ts`): the mod page's, setup's and Home's "Re-authorise
 * mine". Reading only: a member gives a key on the setup page, or finishes a sign-in, and that counts.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { ModReauthDto, ModReauthList } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { findMod } from "../lib/mods/catalog.ts";
import { reauthList, reauthOf } from "../lib/mods/reauth.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["mods"];
const ModParam = z.object({ ws: z.string(), mod: z.string().min(1).max(40) });
const WsParam = z.object({ ws: z.string() });

const one = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/reauth", tags, summary: "What the mod's last change asks each member to give again (a key of their own, a sign-in with more scopes), whether the caller still has to, and how many members did", request: { params: ModParam }, responses: { 200: jsonRes(ModReauthDto), ...errorResponses } });
const mine = createRoute({ method: "get", path: "/workspaces/{ws}/mod-reauth", tags, summary: "The mods on here that wait for the caller to sign in again after a change (Home's Needs you)", request: { params: WsParam }, responses: { 200: jsonRes(ModReauthList), ...errorResponses } });

export function registerModReauthRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(one, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireWorkspace(c, params.ws, "view");
		const place = { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id, projectId: null };
		return c.json(await reauthOf(deps, place, await findMod(deps.db, place, params.mod)), 200);
	});

	v1.openapi(mine, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		return c.json(await reauthList(deps, { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id, projectId: null }), 200);
	});
}
