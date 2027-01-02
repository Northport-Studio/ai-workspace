/**
 * Automations drafted by agents (A60): a sentence becomes an item an agent works on, writing a new `.flow` bundle (or
 * changing one) under the project's `.yard/automations/`. What the agent wrote is on disk, not saved: the changes
 * route compares the bundle's `flow.yaml` with the saved version as diff chips ("flow.yaml +6 −1") and the flow it
 * holds, which Keep changes saves (`PUT /automations/{id}/flow`). Nothing runs until a person turns it on.
 * Drafting needs edit access to the project; reading the changes view access; an automation the caller cannot open
 * is not found.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { AgentItemResult, AutomationChanges, DraftAutomationBody, FlowBundle } from "@yard/shared/contract";
import { diffLines } from "@yard/shared/merge";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import type { App } from "../app.ts";
import { objectLink } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { ensureObject } from "../lib/objects.ts";
import { agentItem, draftAutomationInstructions, titleOf } from "../lib/agent-items.ts";
import { flowYamlOf } from "../lib/automations/bundles.ts";
import { latestVersion } from "../lib/automations/edit.ts";
import { automationById } from "../lib/automations/index.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";
import { liveRunnerWith, runnerCall } from "./objects.ts";

const tags = ["automations"];
const AUTOMATIONS_FOLDER = ".yard/automations";

const draft = createRoute({
	method: "post",
	path: "/projects/{project}/automations/draft",
	tags,
	summary: "Ask an agent to draft an automation (or changes to one); it stays off until someone turns it on",
	request: { params: z.object({ project: z.string() }), body: jsonBody(DraftAutomationBody) },
	responses: { 200: jsonRes(AgentItemResult), ...errorResponses },
});
const changes = createRoute({
	method: "get",
	path: "/automations/{id}/changes",
	tags,
	summary: "What the automation's bundle on disk has that its saved version does not: diff chips and the flow to keep",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(AutomationChanges), ...errorResponses },
});

/** Lines added and removed from `before` to `after`. */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
	const split = (s: string) => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));
	let added = 0;
	let removed = 0;
	for (const ch of diffLines(split(before), split(after))) {
		added += ch.sideLen;
		removed += ch.baseLen;
	}
	return { added, removed };
}

/** The flow a `flow.yaml` holds, checked against yard/flow@1 with the automation's own name; the problems when not. */
export function parseFlowYaml(text: string, name: string): { flow: FlowBundle | null; problems: string[] } {
	let raw: unknown;
	try {
		raw = Bun.YAML.parse(text);
	} catch (err) {
		return { flow: null, problems: [`flow.yaml is not YAML: ${err instanceof Error ? err.message : String(err)}`] };
	}
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { flow: null, problems: ["flow.yaml is not a flow"] };
	const parsed = FlowBundle.safeParse({ ...(raw as Record<string, unknown>), name });
	if (parsed.success) return { flow: parsed.data, problems: [] };
	return { flow: null, problems: parsed.error.issues.slice(0, 5).map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`) };
}

export function registerAutomationDraftRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	v1.openapi(draft, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const body = c.req.valid("json");
		let target: { id: string; slug: string; path: string; title: string } | null = null;
		if (body.automationId) {
			const row = await automationById(db, body.automationId);
			// Another project's automation answers like one that does not exist.
			if (!row || row.projectId !== scope.workspace.id) throw notFound("automation_not_found");
			target = { id: row.objectId, slug: row.slug, path: row.path, title: row.spec.title ?? row.slug };
		}
		const start = { agentAccountId: body.agentAccountId ?? null, planFirst: false, mode: "work" as const, runOn: body.runOn ?? null };
		const result = await agentItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, scope.auth.user, {
			makes: "automation",
			title: target ? `Change ${target.title}: ${titleOf(body.prompt)}` : `Draft automation: ${titleOf(body.prompt)}`,
			body: draftAutomationInstructions(body.prompt, target, AUTOMATIONS_FOLDER),
			start,
		});
		if (target) {
			// "Changing <it>" in Automations, and the item among the automation's links.
			const itemObject = await ensureObject(db, { kind: "item", refId: result.itemId, orgId: scope.org.id, projectId: scope.workspace.id, title: result.title });
			await db.insert(objectLink).values({ orgId: scope.org.id, fromObjectId: itemObject, toObjectId: target.id, relation: "started_from", originObjectId: itemObject, createdBy: scope.auth.user.id }).onConflictDoNothing();
		}
		return c.json(result, 200);
	});

	v1.openapi(changes, async (c) => {
		requireAuth(c);
		const row = await automationById(db, c.req.valid("param").id);
		if (!row?.projectId) throw notFound("automation_not_found");
		const scope = await requireWorkspace(c, row.projectId);
		const version = await latestVersion(deps, row.objectId);
		const saved = flowYamlOf(row);
		// Not on disk yet (pending): the saved version is all there is.
		if (row.bundleState !== "written") return c.json({ files: [], flowYaml: null, flow: null, problems: [], version }, 200);
		const runnerId = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		let onDisk: string;
		try {
			const file = await runnerCall(() => links.call(runnerId, "objects.read", { workspaceId: scope.workspace.id, bundle: row.path, path: "flow.yaml" }, { timeoutMs: 60_000 }));
			onDisk = file.encoding === "utf8" ? file.content : Buffer.from(file.content, "base64").toString("utf8");
		} catch (err) {
			if ((err as { code?: string }).code === "not_found") return c.json({ files: [], flowYaml: null, flow: null, problems: ["The bundle has no flow.yaml"], version }, 200);
			throw err;
		}
		if (onDisk === saved) return c.json({ files: [], flowYaml: onDisk, flow: null, problems: [], version }, 200);
		const { flow, problems } = parseFlowYaml(onDisk, row.slug);
		// The same flow in the agent's own formatting is no change.
		if (flow && Bun.deepEquals(flow, FlowBundle.safeParse(row.spec).data)) return c.json({ files: [], flowYaml: onDisk, flow: null, problems: [], version }, 200);
		const { added, removed } = lineCounts(saved, onDisk);
		return c.json({ files: added || removed ? [{ path: "flow.yaml", added, removed }] : [], flowYaml: onDisk, flow, problems, version }, 200);
	});
}
