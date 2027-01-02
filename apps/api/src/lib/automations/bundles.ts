/**
 * Writing indexed automations out as `.flow` bundles (DM20): the API serialises each pending row's flow to YAML and
 * asks the project's runner (`automations.writeBundles`) to write it. The runner owns the files and never overwrites a
 * bundle that has a `flow.yaml`. Only projects on an online runner; an old runner without the method, or one that
 * writes none on a layout v1 home (before 0.78), leaves the rows pending (tried again later).
 */
import { FLOW_WRITE_MAX, type FlowBundleWrite } from "@yard/shared/protocol";
import { eq, inArray } from "drizzle-orm";
import { action, automation, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { RunnerCallError } from "../link-registry.ts";
import { type AutomationRow, markBundle, pendingBundles } from "./index.ts";
import { startAutomationTriggers } from "./triggers.ts";

type Deps = Pick<AppDeps, "db" | "links">;

/** `flow.yaml` of an index row: the flow as YAML, keys in schema order. Names secrets and `lgn_…` logins only. */
export function flowYamlOf(row: Pick<AutomationRow, "spec">): string {
	return `# yard/flow@1\n${Bun.YAML.stringify(row.spec, null, 2)}`;
}

/** What goes in `.meta/state.json`: ids and flags, no tokens (those stay in the database). */
export function flowStateOf(row: AutomationRow): Record<string, unknown> {
	return { objectId: row.objectId, legacyIds: row.legacyIds, enabled: row.enabled, kind: row.kind };
}

/** `actionSlugs`: the folder (`actions/<slug>/`) of each action a row was made from, whose files become `scripts/`. */
export function bundleWriteOf(row: AutomationRow, actionSlugs: ReadonlyMap<string, string>): FlowBundleWrite {
	const action = row.legacyIds.find((id) => id.startsWith("act_"));
	const folder = action ? actionSlugs.get(action) : undefined;
	return { slug: row.slug, flowYaml: flowYamlOf(row), ...(folder ? { scriptsFrom: folder } : {}), state: flowStateOf(row) };
}

/** Writes a project's pending bundles; how many were written. Leaves rows pending when the runner cannot. */
export async function writePendingBundles(deps: Deps, projectId: string): Promise<{ written: number; pending: number }> {
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, projectId));
	// An empty draft is its agent's to write (`draft.ts`).
	const rows = (await pendingBundles(deps.db, projectId)).filter((r) => r.spec.steps.length > 0);
	if (!ws?.runnerId || rows.length === 0) return { written: 0, pending: rows.length };
	const actionIds = rows.flatMap((r) => r.legacyIds.filter((id) => id.startsWith("act_")));
	const actionSlugs = new Map(actionIds.length ? (await deps.db.select({ id: action.id, slug: action.slug }).from(action).where(inArray(action.id, actionIds))).map((a) => [a.id, a.slug] as const) : []);
	let written = 0;
	for (let i = 0; i < rows.length; i += FLOW_WRITE_MAX) {
		const batch = rows.slice(i, i + FLOW_WRITE_MAX);
		let results;
		try {
			({ results } = await deps.links.call(ws.runnerId, "automations.writeBundles", { workspaceId: projectId, bundles: batch.map((r) => bundleWriteOf(r, actionSlugs)) }, { timeoutMs: 120_000 }));
		} catch (err) {
			// Offline, or a runner too old for the method: try again later.
			if (err instanceof RunnerCallError) return { written, pending: rows.length - written };
			throw err;
		}
		for (const r of results) {
			const row = batch.find((b) => b.slug === r.slug);
			if (!row || r.state === "skipped") continue;
			if (r.state === "failed") await markBundle(deps.db, row.objectId, { ok: false, error: r.error ?? "failed" });
			else {
				await markBundle(deps.db, row.objectId, { ok: true });
				written++;
			}
		}
	}
	return { written, pending: rows.length - written };
}

/**
 * Every 10 minutes (leader only): the projects with pending bundles get them written. Also starts the automations'
 * schedule tick and event system (A56; started from the same place as the writer).
 */
export function startFlowBundleWriter(deps: AppDeps): () => void {
	const stopTriggers = startAutomationTriggers(deps);
	const stopWriter = deps.scheduler.every(
		"flow-bundles",
		10 * 60_000,
		async () => {
			const projects = await deps.db.selectDistinct({ id: automation.projectId }).from(automation).where(eq(automation.bundleState, "pending"));
			for (const p of projects) {
				if (!p.id) continue;
				try {
					await writePendingBundles(deps, p.id);
				} catch (err) {
					console.error(JSON.stringify({ tag: "flow_bundles_failed", projectId: p.id, error: String(err) }));
				}
			}
		},
		{ firstMs: 5 * 60_000 },
	);
	return () => {
		stopWriter();
		stopTriggers();
	};
}
