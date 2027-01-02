/**
 * The flow editor's saves (A58): a new automation, and a new version of one's flow. The index row is the source until
 * the runner holds the bundle; after that the API writes `flow.yaml` through the runner's object methods (the runner
 * owns the files and checks the file against `yard/flow@1` before it writes it). Every save is a version
 * (`automation_version`), so a save made over someone else's newer one can be refused.
 */
import { FlowBundle, type SaveFlowResult } from "@yard/shared/contract";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { RequestError } from "@yard/shared";
import { eq, max } from "drizzle-orm";
import { automation, automationVersion, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { flowYamlOf, writePendingBundles } from "./bundles.ts";
import { saveImported } from "./import.ts";
import { type AutomationRow, summaryOf } from "./index.ts";
import { syncTriggers } from "./triggers.ts";

type Deps = Pick<AppDeps, "db" | "links">;

/** The newest version number of an automation (0 when it has none). */
export async function latestVersion(deps: Pick<AppDeps, "db">, objectId: string): Promise<number> {
	const [r] = await deps.db.select({ n: max(automationVersion.number) }).from(automationVersion).where(eq(automationVersion.objectId, objectId));
	return r?.n ?? 0;
}

/** The detail the editor opens: the summary, the flow and the version a save names as its base. */
export async function automationDetail(deps: Pick<AppDeps, "db">, row: AutomationRow): Promise<SaveFlowResult["automation"]> {
	return { ...(await summaryOf(deps.db, row)), flow: row.spec, version: await latestVersion(deps, row.objectId) };
}

/** Writes pending bundles, as far as the runner lets it: what happened to this one. */
async function writePending(deps: Deps, projectId: string, objectId: string): Promise<Pick<SaveFlowResult, "bundle" | "problem">> {
	try {
		await writePendingBundles(deps, projectId);
	} catch (err) {
		return { bundle: "failed", problem: err instanceof Error ? err.message : String(err) };
	}
	const [row] = await deps.db.select({ state: automation.bundleState, error: automation.bundleError }).from(automation).where(eq(automation.objectId, objectId));
	if (row?.state === "written") return { bundle: "written", problem: null };
	if (row?.state === "failed") return { bundle: "failed", problem: row.error ?? "The computer could not write it." };
	return { bundle: "pending", problem: null };
}

/** A new automation of the project from the editor; its bundle is written when the runner can. */
export async function createAutomation(deps: Deps, projectId: string, flow: FlowBundle, userId: string): Promise<SaveFlowResult> {
	const row = await saveImported(deps, projectId, flow, userId);
	const written = await writePending(deps, projectId, row.objectId);
	const [fresh] = await deps.db.select().from(automation).where(eq(automation.objectId, row.objectId));
	return { automation: await automationDetail(deps, fresh ?? row), version: 1, ...written };
}

/**
 * Saves a new version of an automation's flow. The folder name stays the automation's. Refused with 409
 * `flow_changed` when `baseVersion` is not the newest.
 */
export async function saveFlow(deps: Deps, row: AutomationRow, input: FlowBundle, userId: string, baseVersion?: number): Promise<SaveFlowResult> {
	const { db } = deps;
	const current = await latestVersion(deps, row.objectId);
	if (baseVersion !== undefined && baseVersion !== current) throw new RequestError(409, "flow_changed", "Someone saved this automation since you opened it. Reload to see their version.");
	const parsed = FlowBundle.safeParse({ ...input, name: row.slug });
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		throw new RequestError(400, "invalid_flow", `${issue?.path.length ? `${issue.path.join(".")}: ` : ""}${issue?.message ?? "not a flow"}`);
	}
	const spec = parsed.data;
	const number = current + 1;
	const [updated] = await db
		.update(automation)
		// Saved by a person, so no draft any more; what was wrong with the file goes with the file written over below.
		.set({ spec, kind: spec.kind, trigger: spec.triggers, button: spec.button ?? null, draft: false, ...(row.bundleState === "written" ? { bundleError: null } : {}), updatedAt: new Date() })
		.where(eq(automation.objectId, row.objectId))
		.returning();
	await db.insert(automationVersion).values({ objectId: row.objectId, number, spec, createdBy: userId }).onConflictDoNothing();
	const saved = await syncTriggers(deps, updated!);

	let written: Pick<SaveFlowResult, "bundle" | "problem">;
	if (saved.bundleState !== "written") written = await writePending(deps, saved.projectId!, saved.objectId);
	else written = await writeFlowFile(deps, saved);
	return { automation: await automationDetail(deps, saved), version: number, ...written };
}

/** `flow.yaml` of a bundle the runner holds, written over with the row's flow. */
async function writeFlowFile(deps: Deps, row: AutomationRow): Promise<Pick<SaveFlowResult, "bundle" | "problem">> {
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.projectId!));
	const runnerId = ws?.runnerId;
	if (!runnerId || !deps.links.isOnline(runnerId) || !(deps.links.capabilities(runnerId)?.features ?? []).includes(OBJECTS_FEATURE)) return { bundle: "offline", problem: null };
	try {
		const r = await deps.links.call(runnerId, "objects.write", { workspaceId: row.projectId!, bundle: row.path, path: "flow.yaml", content: flowYamlOf(row), encoding: "utf8" }, { timeoutMs: 60_000 });
		if (r.ok) return { bundle: "written", problem: null };
		return { bundle: "failed", problem: r.errors.map((e) => e.message).join("; ") || r.reason };
	} catch (err) {
		return { bundle: "failed", problem: err instanceof Error ? err.message : String(err) };
	}
}
