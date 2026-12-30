/**
 * Where a run's artifact lives (W43, the Download on the run page): only a path the run itself lists is served, from
 * the root its source wrote it under. A remote run's files were unpacked into its project under
 * `.yard/remote/<remote run>/`, its screenshots into `.yard/screenshots/` (`container.remoteArtifacts`); an automation
 * step's outputs are paths under the workspace home (`actions.outputs`). Anything else is not found.
 */
import type { RootRef } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { actionStepResult } from "../../db/schema/actions.ts";
import { container } from "../../db/schema/agent.ts";
import { remoteRun } from "../../db/schema/remote.ts";
import type { run } from "../../db/schema/runs.ts";

type Row = typeof run.$inferSelect;

export interface ArtifactFile {
	root: RootRef;
	/** The file under `root`. */
	path: string;
	/** The name it is saved under. */
	name: string;
}

const nameOf = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "artifact";
/** A path a run lists never climbs out of where it was written. */
const plain = (path: string) => !!path && !path.startsWith("/") && !path.split("/").some((part) => part === ".." || part === "");

export async function runArtifactFile(db: Db, row: Row, path: string): Promise<ArtifactFile | null> {
	if (!row.projectId || !plain(path)) return null;
	if (row.sourceTable === "remote_run") {
		const [rr] = await db.select({ id: remoteRun.id, containerId: remoteRun.containerId, artifacts: remoteRun.artifacts, screenshots: remoteRun.screenshots }).from(remoteRun).where(eq(remoteRun.id, row.sourceId));
		if (!rr) return null;
		const [ctr] = await db.select({ slug: container.slug, workspaceId: container.workspaceId }).from(container).where(eq(container.id, rr.containerId));
		if (!ctr || ctr.workspaceId !== row.projectId) return null;
		const root: RootRef = { workspaceId: ctr.workspaceId, scope: "container", container: ctr.slug };
		if ((rr.artifacts ?? []).some((a) => a.path === path)) return { root, path: `.yard/remote/${rr.id}/${path}`, name: nameOf(path) };
		if ((rr.screenshots ?? []).includes(path)) return { root, path, name: nameOf(path) };
		return null;
	}
	if (row.sourceTable === "action_run") {
		const steps = await db.select({ workspaceId: actionStepResult.workspaceId, outputs: actionStepResult.outputs }).from(actionStepResult).where(eq(actionStepResult.runId, row.sourceId));
		const step = steps.find((s) => s.workspaceId === row.projectId && s.outputs.some((o) => o.path === path));
		return step ? { root: { workspaceId: step.workspaceId, scope: "workspace" }, path, name: nameOf(path) } : null;
	}
	return null;
}
