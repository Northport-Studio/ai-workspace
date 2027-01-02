/**
 * Work from a doc (A32, plan §3.4): Start work turns the doc into a plan and items (or, `kind: "prototype"`, makes a
 * prototype from it) as an item the agent works on; an issue from a selection is an item whose body is the quote.
 * Both need edit access to the doc's project; a doc in a project the caller cannot open is not found. The doc is named
 * by its index object (`obj_…`) or its own id (`doc_…`).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { AgentItemResult, DocIssueBody, DocStartWorkBody } from "@yard/shared/contract";
import { and, eq, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { docMeta, object } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { agentItem, planFromDocInstructions, prototypeFromDocInstructions, titleOf } from "../lib/agent-items.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["docs"];
const params = z.object({ project: z.string(), doc: z.string() });

const startWorkRoute = createRoute({
	method: "post",
	path: "/projects/{project}/docs/{doc}/start-work",
	tags,
	summary: "Start work from a doc: an agent turns it into a plan and items, or makes a prototype of it",
	request: { params, body: jsonBody(DocStartWorkBody) },
	responses: { 200: jsonRes(AgentItemResult), ...errorResponses },
});
const issueRoute = createRoute({
	method: "post",
	path: "/projects/{project}/docs/{doc}/issue-from-selection",
	tags,
	summary: "Make an item from a doc's selection: the quote is its body, the doc its source",
	request: { params, body: jsonBody(DocIssueBody) },
	responses: { 200: jsonRes(AgentItemResult), ...errorResponses },
});

export function registerDocWorkRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The doc in the project: its own id, title and bundle path, from the index or the workspace's doc list. */
	async function docOf(projectId: string, ref: string, fallbackTitle?: string) {
		const [obj] = await db
			.select({ refId: object.refId, title: object.title, path: object.path })
			.from(object)
			.where(and(eq(object.projectId, projectId), eq(object.kind, "doc"), or(eq(object.id, ref), eq(object.refId, ref))));
		if (obj) return { docId: obj.refId, title: obj.title || fallbackTitle || "Untitled", path: obj.path };
		const [meta] = await db.select({ title: docMeta.title, bundle: docMeta.bundle }).from(docMeta).where(and(eq(docMeta.workspaceId, projectId), eq(docMeta.docId, ref)));
		if (meta) return { docId: ref, title: meta.title || fallbackTitle || "Untitled", path: meta.bundle };
		// A layout v1 doc lives only in the workspace's live document: the page names it by its `doc_…` id.
		if (/^doc_[A-Za-z0-9]+$/.test(ref)) return { docId: ref, title: fallbackTitle || "Untitled", path: null };
		throw notFound("doc_not_found");
	}

	v1.openapi(startWorkRoute, async (c) => {
		const { project, doc: ref } = c.req.valid("param");
		const scope = await requireWorkspace(c, project, "edit");
		const body = c.req.valid("json");
		const doc = await docOf(scope.workspace.id, ref, body.title);
		const prototype = body.kind === "prototype";
		const result = await agentItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, scope.auth.user, {
			title: prototype ? `Prototype of ${doc.title}` : `Plan from ${doc.title}`,
			body: prototype ? prototypeFromDocInstructions(doc) : planFromDocInstructions(doc),
			docId: doc.docId,
			...(prototype ? { makes: "prototype" as const } : {}),
			start: { agentAccountId: body.agentAccountId ?? null, planFirst: prototype ? false : body.planFirst, mode: "work", runOn: body.runOn ?? null },
		});
		return c.json(result, 200);
	});

	v1.openapi(issueRoute, async (c) => {
		const { project, doc: ref } = c.req.valid("param");
		const scope = await requireWorkspace(c, project, "edit");
		const body = c.req.valid("json");
		const doc = await docOf(scope.workspace.id, ref);
		const quote = body.quote.trim();
		const result = await agentItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, scope.auth.user, {
			title: body.title?.trim() || titleOf(quote),
			body: `${quote
				.split("\n")
				.map((l) => `> ${l}`)
				.join("\n")}\n\nFrom [[doc:${doc.docId}]] (${doc.title}).`,
			docId: doc.docId,
			start: null,
		});
		return c.json(result, 200);
	});
}
