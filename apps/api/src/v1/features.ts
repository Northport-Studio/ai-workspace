import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { FeatureStateList, SetFeatureBody } from "@yard/shared/contract";
import { FEATURE_DEFS, FEATURES, isFeature } from "@yard/shared/mod";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { featureStates, setFeature } from "../lib/feature-switch.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["features"];
const OrgParam = z.object({ org: z.string() });

const list = createRoute({
	method: "get",
	path: "/orgs/{org}/features",
	tags,
	summary: "Settings › Features: insights, feedback, preview, research and photos, on or off for the org and (with `project`) for one project. The project's switch wins over the org's; no switch is on, except photos, which is off unless the project has some",
	request: { params: OrgParam, query: z.object({ project: z.string().optional() }) },
	responses: { 200: jsonRes(FeatureStateList), ...errorResponses },
});

const put = createRoute({
	method: "put",
	path: "/orgs/{org}/features/{feature}",
	tags,
	summary: "Turn a feature on or off for the org (org admins) or one project (its owners), or hide it for yourself (`me`, any member). Off hides its places, commands, agent tools and inbox sources; nothing it kept is removed",
	request: { params: OrgParam.extend({ feature: z.enum(FEATURES) }), body: jsonBody(SetFeatureBody) },
	responses: { 200: jsonRes(FeatureStateList), ...errorResponses },
});

/** Spec D5: the switchable core features. Composer, sidebar, messages and checklist are always on and have no switch. */
export function registerFeatureRoutes(v1: App, deps: AppDeps): void {
	// `enabled` is the org's and project's answer; the caller's own switch comes apart as `user`.
	const states = async (orgId: string, project: string | null, userId: string) => ({
		features: (await featureStates(deps.db, { orgId, workspaceId: project, userId })).map((s) => ({ key: s.key, enabled: s.on, org: s.org, project: s.project, user: s.user, name: FEATURE_DEFS[s.key].name, description: FEATURE_DEFS[s.key].description })),
	});
	const projectIn = async (c: Parameters<typeof requireWorkspace>[0], orgId: string, project: string, need: "view" | "own") => {
		const ws = await requireWorkspace(c, project, need);
		if (ws.workspace.orgId !== orgId) throw notFound("workspace_not_found");
		return ws.workspace.id;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const { project } = c.req.valid("query");
		return c.json(await states(scope.org.id, project ? await projectIn(c, scope.org.id, project, "view") : null, scope.auth.user.id), 200);
	});

	v1.openapi(put, async (c) => {
		const { org, feature } = c.req.valid("param");
		const body = c.req.valid("json");
		if (!isFeature(feature)) throw new RequestError(404, "feature_not_found", `No feature "${feature}"`);
		if (body.me) {
			// A person's own switch only hides: anything but off takes it away.
			const scope = await requireOrgMember(c, org);
			const me = scope.auth.user.id;
			await setFeature(deps.db, { orgId: scope.org.id, feature, user: me, enabled: body.enabled === false ? false : null, by: me });
			return c.json(await states(scope.org.id, null, me), 200);
		}
		if (body.project) {
			const scope = await requireOrgMember(c, org);
			const project = await projectIn(c, scope.org.id, body.project, "own");
			await setFeature(deps.db, { orgId: scope.org.id, feature, project, enabled: body.enabled, by: scope.auth.user.id });
			return c.json(await states(scope.org.id, project, scope.auth.user.id), 200);
		}
		const scope = await requireOrgAdmin(c, org);
		await setFeature(deps.db, { orgId: scope.org.id, feature, enabled: body.enabled, by: scope.auth.user.id });
		return c.json(await states(scope.org.id, null, scope.auth.user.id), 200);
	});
}
