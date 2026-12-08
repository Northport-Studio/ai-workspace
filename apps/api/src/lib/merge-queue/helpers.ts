import type { MergeQueueState } from "@yard/shared/contract";
import { criteriaHolding } from "@yard/shared/ui/app/container-status.ts";
import { and, eq, or } from "drizzle-orm";
import { type mergeQueueItem, repo, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { type ContainerRow, isBlockedCriterion } from "../containers.ts";

/** Types, constants and pure helpers of the merge queue (`../merge-queue.ts`). */

export type ItemRow = typeof mergeQueueItem.$inferSelect;
export type UserRef = { id: string; name: string; email: string };
export type Method = ItemRow["method"];

/** The workspace's "Ask before" has Merging to main: only a person's Merge queues a project, never an agent or autopilot. */
export async function mergeNeedsPerson(db: AppDeps["db"], workspaceId: string): Promise<boolean> {
	const [ws] = await db.select({ askBefore: workspace.askBefore }).from(workspace).where(eq(workspace.id, workspaceId));
	return !!ws?.askBefore.some((a) => a.kind === "merge");
}

/** Items the queue still works on, in `position` order. Only the first is worked on at a time. */
export const ACTIVE: MergeQueueState[] =["queued", "preparing", "resolving", "waiting", "checks", "merging"];
/** Items that still hold their project: it cannot be queued a second time (a failed one is retried instead). */
export const HELD: MergeQueueState[] = [...ACTIVE, "failed"];

export type QueuePlace = { state: MergeQueueState; position: number; error: string | null; paused: boolean; into: string | null };
/** Turns the agent gets to resolve one project's conflicts. */
export const MAX_ATTEMPTS = 2;
/** Errors in a row (GitHub or the runner not answering) before an item is given up. */
export const MAX_ERRORS = 3;
/** Secondary rate limits in a row on one item (no step getting through between them) before it is given up. */
export const MAX_SECONDARY_LIMITS = 5;
/** Below this many requests left of the hour, the queue waits for the reset: page loads and merges by hand keep the rest. */
export const RESERVE = 100;
/** A wait for GitHub's rate limit is at most this long; the step then finds out again. */
export const MAX_LIMIT_WAIT_MS = 60 * 60_000;
/** How many finished items `list` shows. */
export const HISTORY = 10;

/** What one step of the front item did: it finished (the next one can start), or it waits for something to wake it. */
export type Step = "next" | "again" | "wait";

/**
 * Must-haves a project's spec still has open that are not blocked by the base branch: 0 once someone accepted it as it
 * is. Open shoulds and nice-to-haves never hold the queue; without priorities every open criterion is a must-have.
 */
export function openUnblocked(row: Pick<ContainerRow, "criteriaAcceptedAt" | "criteriaTotal" | "criteriaDone" | "criteriaSkipped" | "criteriaOpen" | "criteriaBreakdown">): number {
	if (row.criteriaAcceptedAt) return 0;
	const open = criteriaHolding({ done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, breakdown: row.criteriaBreakdown });
	return Math.max(0, open - row.criteriaOpen.filter((item) => (item.priority ?? "must") === "must" && isBlockedCriterion(item)).length);
}

interface PullRef {
	number?: number;
}

/** A webhook's repository is a connected one, or the parent a connected fork opens its pull requests on. */
export const onRepo = (fullName: string) => or(eq(repo.fullName, fullName), and(eq(repo.parent, fullName), eq(repo.pullsToParent, true)));

/**
 * What a GitHub webhook is about, for matching it to a queued pull request: its repository, the pull request numbers,
 * branches and commits it names, and whether it says something finished (a check completed, a status that is not
 * pending). Null for events the queue does not follow.
 */
export function aboutOf(event: string, payload: unknown): { fullName: string; numbers: number[]; branches: string[]; shas: string[]; finished: boolean } | null {
	const p = payload as {
		action?: string;
		repository?: { full_name?: string };
		pull_request?: { number?: number; head?: { ref?: string; sha?: string } };
		check_run?: { status?: string; head_sha?: string; pull_requests?: PullRef[]; check_suite?: { head_branch?: string | null } };
		check_suite?: { status?: string; head_sha?: string; head_branch?: string | null; pull_requests?: PullRef[] };
		sha?: string;
		state?: string;
		branches?: { name?: string }[];
	};
	const fullName = p.repository?.full_name;
	if (!fullName) return null;
	const list = <T>(...values: (T | null | undefined)[]): T[] => values.filter((v): v is T => v !== null && v !== undefined);
	const numbers = (prs: PullRef[] | undefined) => list(...(prs ?? []).map((pr) => pr.number));
	switch (event) {
		case "pull_request":
			return { fullName, numbers: list(p.pull_request?.number), branches: list(p.pull_request?.head?.ref), shas: list(p.pull_request?.head?.sha), finished: true };
		case "check_run":
			return { fullName, numbers: numbers(p.check_run?.pull_requests), branches: list(p.check_run?.check_suite?.head_branch), shas: list(p.check_run?.head_sha), finished: p.action === "completed" || p.check_run?.status === "completed" };
		case "check_suite":
			return { fullName, numbers: numbers(p.check_suite?.pull_requests), branches: list(p.check_suite?.head_branch), shas: list(p.check_suite?.head_sha), finished: p.action === "completed" || p.check_suite?.status === "completed" };
		case "status":
			return { fullName, numbers: [], branches: list(...(p.branches ?? []).map((b) => b.name)), shas: list(p.sha), finished: p.state !== "pending" };
		default:
			return null;
	}
}

/** `renumbered migrations in atlas: 0042_a → 0043_a`: what renumbering after a merge moved, in one line. */
export function renumberedLine(slug: string, moved: { from: string; to: string }[]): string {
	const name = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.sql$/, "");
	return `renumbered ${moved.length === 1 ? "a migration" : "migrations"} in ${slug} after merging the base: ${moved.map((m) => `${name(m.from)} → ${name(m.to)}`).join(", ")}.`;
}

/** The "## Summary" section of a project's report, at most about 1200 characters; null without one. */
export function reportSummary(report: string | null | undefined): string | null {
	const match = report?.match(/^##\s+Summary\s*\n([\s\S]*?)(?=^##?\s|(?![\s\S]))/m);
	const text = match?.[1]?.trim();
	if (!text) return null;
	return text.length > 1200 ? `${text.slice(0, 1200).replace(/\s+\S*$/, "")} …` : text;
}
