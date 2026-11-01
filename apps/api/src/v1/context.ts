import { type ContextEntity, ContextExpandBody, ContextExpandResult } from "@yard/shared/contract";
import type { App } from "../app.ts";
import { createRoute, z } from "@hono/zod-openapi";
import { entityKey, type EntityRef, type LeftOutReason, resolveContext } from "@yard/shared/entity";
import { eq } from "drizzle-orm";
import { repo, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { workspaceHost } from "../lib/chat/context-host.ts";
import { docsPlace } from "../lib/sheets.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["Context"];
const expand = createRoute({
	method: "post",
	path: "/workspaces/{ws}/context/expand",
	tags,
	summary: "What dropped things bring along: each thing they reference, nested, with why it came, and what was left out and why",
	request: { params: z.object({ ws: z.string() }), body: jsonBody(ContextExpandBody) },
	responses: { 200: jsonRes(ContextExpandResult), ...errorResponses },
});

const REASON: Record<LeftOutReason, string> = {
	budget: "Left out: this is already a lot of files",
	depth: "Left out: too many links away",
	missing: "Left out: it is gone",
	"no access": "Left out: you cannot open it",
};

/** Why a thing came, as the draft says it: from what brought it, in the words of what it is. */
function whyCame(item: { kind: string; ref: EntityRef }, via: EntityRef | undefined, viaName: string): string {
	if (!via) return "You dropped this";
	const what = item.ref.kind === "doc" ? "doc" : item.ref.kind === "project" ? "project" : item.ref.kind === "prototype" ? "prototype" : item.ref.kind === "canvas" ? "sheet" : item.ref.kind === "repo" ? "repository" : item.ref.kind === "file" ? (/\.(png|jpe?g|gif|webp|svg)$/i.test(item.ref.id) ? "picture" : "file") : "item";
	if (via.kind === "project") return what === "doc" ? "That project made this doc" : `That project has this ${what}`;
	if (via.kind === "canvas") return `It is on “${viaName}”`;
	return what === "picture" ? "It shows this picture" : `It links this ${what}`;
}

const wire = (ref: EntityRef): ContextEntity => ({ kind: ref.kind, id: ref.id, ...(ref.label ? { label: ref.label.slice(0, 300) } : {}), ...(ref.blockType ? { blockType: ref.blockType } : {}), ...(ref.scope ? { scope: ref.scope } : {}), ...(ref.repo ? { repo: ref.repo } : {}), ...(ref.parts?.length ? { parts: ref.parts } : {}) });

export function registerContextRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(expand, async (c) => {
		const { db } = deps;
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const runnerId = scope.workspace.runnerId ?? "";
		const mounted = await db.select({ repoId: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, scope.workspace.id));
		const docsHome = await docsPlace(db, scope.auth.user.id, scope.workspace.id, null);
		const host = workspaceHost(deps, { runnerId, userId: scope.auth.user.id, workspaceId: scope.workspace.id }, { home: null, docSheets: [...new Set([docsHome?.sheetId ?? null, null])], repos: mounted });
		const plan = await resolveContext(c.req.valid("json").entities as EntityRef[], host);
		const titles = new Map(plan.items.map((item) => [entityKey(item.ref), item.title]));
		const viaName = (via: EntityRef) => titles.get(entityKey(via)) || via.label || via.id;
		return c.json(
			{
				items: plan.items.map((item) => ({
					key: entityKey(item.ref),
					ref: wire(item.ref),
					kind: item.kind,
					title: item.title,
					depth: item.depth,
					via: item.via ? entityKey(item.via) : null,
					why: whyCame(item, item.via, item.via ? viaName(item.via) : ""),
					files: item.files.map((f) => f.path),
				})),
				leftOut: plan.leftOut.map((left) => ({ key: entityKey(left.ref), ref: wire(left.ref), reason: left.reason, via: left.via ? entityKey(left.via) : null, why: REASON[left.reason] })),
			},
			200,
		);
	});
}
