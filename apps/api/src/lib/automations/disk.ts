/**
 * Automations found on the computer: a `.flow` folder nobody made in the app (an agent wrote it, a person added it,
 * git brought it) is indexed as a draft that is off. The runner lists the folders (`automations.list`, which first
 * brings home what an agent wrote in its item's folder); here each gets its row:
 *
 * - a folder with no row: a draft, off, made by the item it came from;
 * - one whose `flow.yaml` does not parse: a draft with its problems, which cannot be turned on;
 * - a draft's row follows its file, a version per change; a row someone saved or turned on keeps the saved flow (what
 *   runs), and the file's edits stay changes to review (`GET /automations/{id}/changes`);
 * - a draft whose folder is gone goes too.
 *
 * Nothing here starts a run or turns anything on.
 */
import { type FlowBundle, FlowBundle as FlowSchema, flowBundleDir } from "@yard/shared/contract";
import { AUTOMATIONS_FEATURE } from "@yard/shared/protocol";
import { and, eq, max } from "drizzle-orm";
import { automation, automationVersion, object, project, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { madeInItem } from "../agent-work.ts";
import { ensureObject } from "../objects.ts";
import { writePendingBundles } from "./bundles.ts";
import type { AutomationRow } from "./index.ts";

type Deps = Pick<AppDeps, "db" | "links" | "broker">;

/** A folder as the runner lists it. */
export interface DiskFlow {
	slug: string;
	ok: boolean;
	problems: string[];
	flow: Record<string, unknown> | null;
	/** The item's folder (its container slug) it was brought home from. */
	from?: string | null;
}

/** A list read asks the computer at most this often; a change on the computer asks at once. */
const MIN_INTERVAL_MS = 5_000;
const CHANGED_DEBOUNCE_MS = 400;
const MISSING = "Its folder is not on the computer any more";

/** A name for a folder whose flow does not parse. */
const titleOfSlug = (slug: string): string => {
	const words = slug.replace(/[-_.]+/g, " ").trim();
	return words ? words[0]!.toUpperCase() + words.slice(1) : slug;
};

/** What a row holds for a `flow.yaml` that never parsed: a name and no steps, so there is nothing to run. */
export const emptyFlow = (slug: string): FlowBundle => ({ ...FlowSchema.parse({ schema: "yard/flow@1", name: "draft", title: titleOfSlug(slug), steps: [{ id: "a", name: "a", type: "script", run: "true" }] }), name: slug, steps: [] });

/** A draft with nothing in it yet, waiting for its agent to write the folder: there is nothing for the app to write. */
export const isAwaited = (row: Pick<AutomationRow, "spec" | "draft" | "bundleState">): boolean => row.draft && row.bundleState === "pending" && row.spec.steps.length === 0;

const note = (problems: readonly string[]): string | null => (problems.length ? problems.join("\n").slice(0, 2000) : null);

/** Whether a row's flow can run at all: a draft whose file does not parse cannot. */
export const flowRunnable = (row: Pick<AutomationRow, "spec" | "draft" | "bundleError">): boolean => row.spec.steps.length > 0 && !(row.draft && row.bundleError);

async function addVersion(deps: Pick<Deps, "db">, objectId: string, spec: FlowBundle, userId: string | null): Promise<void> {
	const [v] = await deps.db.select({ n: max(automationVersion.number) }).from(automationVersion).where(eq(automationVersion.objectId, objectId));
	await deps.db.insert(automationVersion).values({ objectId, number: (v?.n ?? 0) + 1, spec, createdBy: userId }).onConflictDoNothing();
}

/** Brings the index in step with the folders; the slugs whose row changed. */
export async function indexDiskFlows(deps: Pick<Deps, "db">, projectId: string, disk: readonly DiskFlow[], opts: { truncated?: boolean } = {}): Promise<string[]> {
	const { db } = deps;
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) return [];
	const rows = await db.select({ row: automation, deletedAt: object.deletedAt }).from(automation).innerJoin(object, eq(object.id, automation.objectId)).where(eq(automation.projectId, projectId));
	const bySlug = new Map(rows.map((r) => [r.row.slug, r]));
	const changed: string[] = [];
	for (const d of disk) {
		const parsed = d.flow ? FlowSchema.safeParse(d.flow) : null;
		const flow = parsed?.success ? parsed.data : null;
		const problems = flow ? [] : d.problems.length ? d.problems : ["flow.yaml is not a flow this version of Yard knows"];
		const had = bySlug.get(d.slug);
		if (had && !had.deletedAt) {
			if (await follow(deps, had.row, flow, problems)) changed.push(d.slug);
			continue;
		}
		const made = d.from ? await madeInItem(db, projectId, d.from) : null;
		const spec = flow ?? emptyFlow(d.slug);
		const path = flowBundleDir(d.slug);
		// Off, whatever the file says: only a person turns it on.
		const off = { kind: spec.kind, enabled: false, draft: true, trigger: spec.triggers, spec, nextRunAt: null, button: spec.button ?? null, path, bundleState: "written" as const, bundleError: note(problems), bundleWrittenAt: new Date() };
		if (had) {
			// Deleted before and written again: the same automation, as a new draft.
			await db.update(object).set({ deletedAt: null, path, title: spec.title, updatedAt: new Date() }).where(eq(object.id, had.row.objectId));
			await db.update(automation).set({ ...off, updatedAt: new Date() }).where(eq(automation.objectId, had.row.objectId));
			await addVersion(deps, had.row.objectId, spec, made?.userId ?? null);
			if (made) await made.link(had.row.objectId);
			changed.push(d.slug);
			continue;
		}
		const objectId = await ensureObject(db, { kind: "automation", refId: `${projectId}/${d.slug}`, orgId: p.orgId, projectId, title: spec.title, path });
		const inserted = await db.insert(automation).values({ objectId, orgId: p.orgId, projectId, slug: d.slug, ownerId: made?.userId ?? null, ...off }).onConflictDoNothing().returning({ id: automation.objectId });
		if (!inserted.length) continue;
		await db.insert(automationVersion).values({ objectId, number: 1, spec, createdBy: made?.userId ?? null }).onConflictDoNothing();
		if (made) await made.link(objectId);
		changed.push(d.slug);
	}
	if (!opts.truncated) {
		const there = new Set(disk.map((d) => d.slug));
		for (const { row, deletedAt } of rows) {
			if (deletedAt || there.has(row.slug) || row.bundleState !== "written") continue;
			if (row.draft) await db.update(object).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(object.id, row.objectId));
			else if (row.bundleError === MISSING) continue;
			else await db.update(automation).set({ bundleError: MISSING }).where(eq(automation.objectId, row.objectId));
			changed.push(row.slug);
		}
	}
	return changed;
}

/** A row whose folder is there: a draft takes the file's flow, a saved one only says what is wrong with the file. */
async function follow(deps: Pick<Deps, "db">, row: AutomationRow, flow: FlowBundle | null, problems: string[]): Promise<boolean> {
	// An empty draft an agent was asked to write (`draft.ts`): the folder it wrote is this row's.
	const awaited = isAwaited(row);
	// The app has not written its folder yet: what is there is not this row's.
	if (row.bundleState !== "written" && !awaited) return false;
	const error = note(problems);
	const spec = row.draft && flow && !Bun.deepEquals(flow, FlowSchema.safeParse(row.spec).data) ? flow : null;
	if (!spec && error === row.bundleError && !awaited) return false;
	// Still a draft when written: someone may have turned it on since it was read.
	const where = row.draft ? and(eq(automation.objectId, row.objectId), eq(automation.draft, true)) : eq(automation.objectId, row.objectId);
	const saved = await deps.db
		.update(automation)
		.set({ bundleError: error, ...(awaited ? { bundleState: "written" as const, bundleWrittenAt: new Date() } : {}), ...(spec ? { spec, kind: spec.kind, trigger: spec.triggers, button: spec.button ?? null, updatedAt: new Date() } : {}) })
		.where(where)
		.returning({ id: automation.objectId });
	if (!saved.length) return false;
	if (spec) {
		await deps.db.update(object).set({ title: spec.title, updatedAt: new Date() }).where(eq(object.id, row.objectId));
		await addVersion(deps, row.objectId, spec, row.ownerId);
	}
	return true;
}

const running = new Map<string, Promise<void>>();
const doneAt = new Map<string, number>();

async function read(deps: Deps, projectId: string): Promise<void> {
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, projectId));
	const runnerId = ws?.runnerId;
	if (!runnerId || !deps.links.isOnline(runnerId) || !(deps.links.capabilities(runnerId)?.features ?? []).includes(AUTOMATIONS_FEATURE)) return;
	// Folders of automations someone turned on are not written over by what an agent has in its item's folder.
	const on = await deps.db.select({ slug: automation.slug }).from(automation).where(and(eq(automation.projectId, projectId), eq(automation.enabled, true)));
	const { bundles, truncated } = await deps.links.call(runnerId, "automations.list", { workspaceId: projectId, keep: on.map((r) => r.slug) }, { timeoutMs: 60_000 });
	const changed = await indexDiskFlows(deps, projectId, bundles, { truncated });
	// Saved ones the computer has no folder of yet: their script steps cannot run without it.
	await writePendingBundles(deps, projectId);
	if (changed.length) deps.broker.publish(`ws:${projectId}`, "fs.changed", { workspaceId: projectId, container: null, paths: changed.map((s) => `${flowBundleDir(s)}/flow.yaml`) });
}

/** Reads a project's folders into the index: shared while one is under way, at most every few seconds unless `force`. */
export function syncDiskFlows(deps: Deps, projectId: string, opts: { force?: boolean } = {}): Promise<void> {
	const now = running.get(projectId);
	if (now && !opts.force) return now;
	if (!opts.force && Date.now() - (doneAt.get(projectId) ?? 0) < MIN_INTERVAL_MS) return Promise.resolve();
	const job = (now ?? Promise.resolve())
		.then(() => read(deps, projectId))
		.catch((err) => console.error(JSON.stringify({ tag: "automations_disk_failed", projectId, error: String(err instanceof Error ? err.message : err) })))
		.finally(() => {
			doneAt.set(projectId, Date.now());
			if (running.get(projectId) === job) running.delete(projectId);
		});
	running.set(projectId, job);
	return job;
}

/** Reads the folders when an agent's turn ends in a project (`git.changed`), or a flow in its home changes. */
export function startDiskFlowWatch(deps: Deps & Pick<AppDeps, "workspaces">): void {
	const waiting = new Map<string, ReturnType<typeof setTimeout>>();
	const changed = async (runnerId: string, workspaceId: string) => {
		if (!(await deps.workspaces.hostedBy(runnerId, workspaceId))) return;
		clearTimeout(waiting.get(workspaceId));
		waiting.set(
			workspaceId,
			setTimeout(() => {
				waiting.delete(workspaceId);
				void syncDiskFlows(deps, workspaceId, { force: true });
			}, CHANGED_DEBOUNCE_MS),
		);
	};
	deps.links.on("git.changed", (runnerId, p) => void changed(runnerId, p.workspaceId));
	deps.links.on("fs.changed", (runnerId, p) => {
		if (p.paths.some((path) => path.includes(".yard/automations/"))) void changed(runnerId, p.workspaceId);
	});
}
