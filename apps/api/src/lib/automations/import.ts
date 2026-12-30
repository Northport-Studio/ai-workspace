/**
 * Importing health checks (A62): a curl command, a Postman collection or an OpenAPI 3 document becomes a `.flow` with
 * HTTP steps and a `health` block, through the monitors' parsers (lib/monitors/import). With `dryRun` nothing is
 * saved; otherwise it is indexed as an automation made on the merged engine (no old row behind it), its bundle pending
 * until the runner writes it.
 */
import { DEFAULT_ALERT_SETTINGS, FlowBundle, flowBundleDir, flowFromMonitorFlow, type ImportAutomationsBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation, automationVersion, project } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { importFlow } from "../monitors/import/index.ts";
import { ensureObject } from "../objects.ts";
import { type AutomationRow, freeSlug } from "./index.ts";
import { syncTriggers } from "./triggers.ts";

/** The flow an import makes; `warnings` are the parser's (variables to create, what was left out). */
export function importedFlow(body: Pick<ImportAutomationsBody, "format" | "source" | "name" | "schedule">): { flow: FlowBundle; warnings: string[] } {
	const parsed = importFlow(body.format, body.source, body.name);
	const made = flowFromMonitorFlow({ id: "", name: parsed.name, steps: parsed.steps, schedule: body.schedule?.trim() || null, timezone: "UTC", environmentId: null, alerts: DEFAULT_ALERT_SETTINGS });
	const { legacy: _legacy, ...flow } = made;
	return { flow: FlowBundle.parse(flow), warnings: parsed.warnings };
}

/** Saves an imported flow as a new automation of the project. */
export async function saveImported(deps: Pick<AppDeps, "db">, projectId: string, flow: FlowBundle, userId: string): Promise<AutomationRow> {
	const { db } = deps;
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) throw new Error("project not found");
	const taken = new Set((await db.select({ slug: automation.slug }).from(automation).where(eq(automation.projectId, projectId))).map((r) => r.slug));
	const slug = freeSlug(flow.name, taken);
	const spec = FlowBundle.parse({ ...flow, name: slug });
	const path = flowBundleDir(slug);
	const objectId = await ensureObject(db, { kind: "automation", refId: `${projectId}/${slug}`, orgId: p.orgId, projectId, title: spec.title, path });
	const [row] = await db
		.insert(automation)
		.values({ objectId, orgId: p.orgId, projectId, slug, kind: spec.kind, enabled: true, trigger: spec.triggers, spec, ownerId: userId, button: spec.button ?? null, path })
		.returning();
	await db.insert(automationVersion).values({ objectId, number: 1, spec, createdBy: userId }).onConflictDoNothing();
	return syncTriggers(deps, row!);
}
