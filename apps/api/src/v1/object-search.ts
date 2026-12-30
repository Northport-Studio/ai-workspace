/**
 * Search over every object of an org and the mention resolver (plan D, DM15): the command palette, Files search and
 * the `@`/`#` pickers read these. Results are only what the caller may open (lib/object-search.ts); a key-held caller
 * (an agent or tool) gets only what is shared.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { MentionResolveBody, MentionResolveResult, ObjectBacklinks, ObjectResolveBody, ObjectResolveResult, ObjectSearchResult } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { backlinksOf, resolveObjects } from "../lib/object-refs.ts";
import { OBJECT_SEARCH_MAX, resolveMentions, searchObjects, type SearchCaller, visibleProjects } from "../lib/object-search.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember, type OrgScope } from "../lib/scope.ts";

const tags = ["search"];
const OrgParam = z.object({ org: z.string() });
const SearchQuery = z.object({
	q: z.string().max(200).default(""),
	/** Comma-separated kinds (`item,doc,automation`). */
	kinds: z.string().max(400).optional(),
	project: z.string().max(64).optional(),
	limit: z.coerce.number().int().min(1).max(OBJECT_SEARCH_MAX).optional(),
});

const search = createRoute({ method: "get", path: "/orgs/{org}/search", tags, summary: "Objects of every kind matching a title, path or KEY-n, that the caller may open", request: { params: OrgParam, query: SearchQuery }, responses: { 200: jsonRes(ObjectSearchResult), ...errorResponses } });
const resolve = createRoute({ method: "post", path: "/orgs/{org}/mentions/resolve", tags, summary: "What each @person, @agent and #KEY-n in a text names", request: { params: OrgParam, body: jsonBody(MentionResolveBody) }, responses: { 200: jsonRes(MentionResolveResult), ...errorResponses } });

const resolveRefs = createRoute({ method: "post", path: "/orgs/{org}/objects/resolve", tags, summary: "Up to 100 objects by id, each with whether the caller may open it (object chips)", request: { params: OrgParam, body: jsonBody(ObjectResolveBody) }, responses: { 200: jsonRes(ObjectResolveResult), ...errorResponses } });
const BacklinksQuery = z.object({ object: z.string().max(64) });
const backlinks = createRoute({ method: "get", path: "/orgs/{org}/backlinks", tags, summary: "What links to an object, limited to what the caller may open", request: { params: OrgParam, query: BacklinksQuery }, responses: { 200: jsonRes(ObjectBacklinks), ...errorResponses } });

const callerOf = (scope: OrgScope): SearchCaller => ({ orgId: scope.org.id, userId: scope.auth.user.id, orgRole: scope.role, forAgent: !!scope.auth.apiKey });

export function registerObjectSearchRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(search, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const query = c.req.valid("query");
		const caller = callerOf(scope);
		let projectId: string | undefined;
		const wanted = query.project;
		if (wanted) {
			// By id or key; a project the caller cannot open finds nothing (not an error, so it cannot be probed).
			const projects = await visibleProjects(db, caller);
			projectId = projects.has(wanted) ? wanted : ([...projects].find(([, p]) => p.key === wanted.toUpperCase())?.[0] ?? "none");
		}
		const kinds = query.kinds
			?.split(",")
			.map((k) => k.trim())
			.filter(Boolean);
		return c.json({ results: await searchObjects(db, caller, { q: query.q, kinds, projectId, limit: query.limit }) }, 200);
	});

	v1.openapi(resolve, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await resolveMentions(db, callerOf(scope), c.req.valid("json").text), 200);
	});

	v1.openapi(resolveRefs, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ objects: await resolveObjects(db, callerOf(scope), c.req.valid("json").ids) }, 200);
	});

	v1.openapi(backlinks, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await backlinksOf(db, callerOf(scope), c.req.valid("query").object), 200);
	});
}
