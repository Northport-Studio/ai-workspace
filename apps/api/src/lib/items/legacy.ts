/**
 * What an item holds of the rows it was made from (plan D, DM11/DM12), pure: a container (the work, its agent and
 * checkouts) and its task (the plan card), either or both. Where both say something the task wins on what a person
 * plans (title, assignee, dates, cycle) and the container on what the work is doing (agent state, plan, progress).
 * The JSON parts go through the shared normalizers (`{v:1,…}`, DM3); a value they cannot read is left null here (the
 * `normalize-scan` job counts those) so one bad column never stops the rest of the item being written.
 */
import { type ItemPart } from "../../db/schema/item.ts";
import type { container, item, task } from "../../db/schema/index.ts";
import { normalizeContainerPlan, normalizeLifecycle, normalizeLinks, normalizeNeeds, normalizeProgress, normalizeReview, normalizeTaskAgent, tryNormalize } from "@yard/shared/normalize";

export type ContainerRow = typeof container.$inferSelect;
export type TaskRow = typeof task.$inferSelect;
export type ItemInsert = typeof item.$inferInsert;
/** The fields of an item its legacy rows decide (everything but id, org, project, number and parent). */
export type LegacyItemFields = Omit<ItemInsert, "id" | "orgId" | "projectId" | "number" | "parentId" | "createdAt">;

const part = <T>(normalize: (x: unknown) => T, x: unknown): ItemPart | null => {
	const r = tryNormalize(normalize, x);
	return r.ok && r.value ? (r.value as unknown as ItemPart) : null;
};

const iso = (t: Date | string | null | undefined): string | null => (t == null ? null : typeof t === "string" ? t : t.toISOString());

/** The stored status a task's status stands for; null where the derived status reads the rest (W 3.1). */
const TASK_STATUS: Record<TaskRow["status"], ItemInsert["status"]> = { todo: null, doing: null, review: "review", done: "done", dropped: "dropped" };

export function itemFromLegacy(rows: { container?: ContainerRow | null; task?: TaskRow | null }): LegacyItemFields {
	const c = rows.container ?? null;
	const t = rows.task ?? null;
	if (!c && !t) throw new Error("an item needs a container or a task");
	const lifecycle = part(normalizeLifecycle, {
		startedAt: c && !c.unstarted ? iso(c.createdAt) : null,
		readyToMergeAt: iso(c?.readyToMergeAt),
		mergedAt: null,
		closedAt: iso(c?.closedAt) ?? (t?.status === "done" ? iso(t.doneAt) : null),
		droppedAt: t?.status === "dropped" ? (iso(t.doneAt) ?? iso(t.createdAt)) : null,
	});
	const out: LegacyItemFields = {
		kind: "task",
		title: t?.title ?? c!.title,
		taskId: t?.id ?? null,
		containerId: c?.id ?? null,
		status: t ? TASK_STATUS[t.status] : null,
		body: t?.body ?? null,
		assigneeUserId: t?.assigneeId ?? null,
		milestoneId: t?.cycleId ?? null,
		cycleGoalId: t?.cycleGoalId ?? null,
		area: t?.area ?? null,
		plannedOn: t?.plannedOn ?? null,
		dueOn: t?.dueOn ?? null,
		effort: t?.effort ?? null,
		impact: t?.impact ?? null,
		position: t?.position ?? null,
		docId: t?.docId ?? c?.sourceDocId ?? null,
		repoIds: t?.repoIds ?? null,
		agentPref: t ? part(normalizeTaskAgent, t.agent) : null,
		createdBy: t?.createdBy ?? c?.createdBy ?? null,
		lifecycle,
		// The container's side.
		slug: c?.slug ?? null,
		instructions: c?.instructions ?? null,
		flow: c?.flow ?? null,
		checkoutMode: c?.checkoutMode ?? null,
		unstarted: c ? c.unstarted : false,
		agentState: c?.agentState ?? null,
		plan: c ? part(normalizeContainerPlan, c.plan) : null,
		progress: c ? part(normalizeProgress, c.progress) : null,
		report: c?.report != null ? { v: 1, text: c.report, at: iso(c.reportAt) } : null,
		links: c ? part(normalizeLinks, { links: c.links, linkedItems: c.linkedItems }) : null,
		needs: c ? part(normalizeNeeds, c.needs) : null,
		review: c ? part(normalizeReview, c.review) : null,
		context: c?.context ?? null,
		criteriaDone: c?.criteriaDone ?? 0,
		criteriaTotal: c?.criteriaTotal ?? 0,
		additions: c?.additions ?? 0,
		deletions: c?.deletions ?? 0,
		startedBy: c?.startedBy ?? null,
		// A container being deleted takes a container-only item to the trash; a task keeps its item alive.
		deletedAt: t ? null : (c?.deletedAt ?? c?.deletingAt ?? null),
	};
	return out;
}
