import type { StatusTone } from "@yard/shared/ui";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { statusShip } from "#lib/container/progress.ts";

/**
 * What a project needs, the same in the Projects menu, the projects sidebar and the home page's "Needs you":
 * the agent asked something (`needs_you`), the work is done and waits for a review and a push (`review`), the
 * agent is at it (`running`, at whatever stage the project is), or it is a draft or stopped with no agent at work (`drafts`).
 */
export type ProjectGroup = "needs_you" | "review" | "running" | "drafts";

export const GROUP_ORDER: ProjectGroup[] = ["needs_you", "review", "running", "drafts"];
export const GROUP_HEADING: Record<ProjectGroup, string> = { needs_you: "Needs you", review: "Ready for review", running: "Running", drafts: "Drafts" };

type ProjectLike = Pick<ContainerDto, "status" | "agentState" | "flow" | "criteria"> & { repos?: ContainerDto["repos"] };

export function projectStatus(container: ProjectLike): { label: string; tone: StatusTone; kind: ReturnType<typeof containerStatusInfo>["kind"] } {
	const info = containerStatusInfo(container.status, {
		direct: container.flow === "direct",
		agentState: container.agentState,
		criteria: container.criteria ? { done: container.criteria.done, total: container.criteria.total, accepted: !!container.criteria.acceptedAt } : null,
		ship: container.repos ? statusShip({ status: container.status, repos: container.repos }) : null,
	});
	return { label: info.label, tone: info.tone, kind: info.kind };
}

export function projectGroup(container: ProjectLike): ProjectGroup {
	const { kind } = projectStatus(container);
	if (kind === "needs_input" || kind === "setup_failed" || kind === "error") return "needs_you";
	if (kind === "done" || kind === "done_open") return "review";
	if (kind === "working" || kind === "background" || kind === "creating") return "running";
	return "drafts";
}

/** The one next step, starting with a verb, as a row says it ("Answer the agent", "Review changes"). */
export function nextStep(container: ProjectLike): string {
	const { kind } = projectStatus(container);
	switch (kind) {
		case "needs_input":
			return "Answer the agent";
		case "setup_failed":
		case "error":
			return "Look at what failed";
		case "done":
		case "done_open":
			return "Review changes";
		case "draft":
			return "Review the spec";
		case "stopped":
			return "Resume the work";
		case "creating":
			return "Wait for the spec";
		default:
			return "Follow the work";
	}
}

/** Projects in the order of their groups, then newest first within one. */
export function groupProjects<T extends ProjectLike & { updatedAt: string }>(list: T[]): { group: ProjectGroup; items: T[] }[] {
	return GROUP_ORDER.map((group) => ({
		group,
		items: list.filter((item) => projectGroup(item) === group).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
	})).filter((entry) => entry.items.length > 0);
}

/**
 * Where to go once `closing` is closed: the project after it in the order the sidebar lists them, or the one before
 * when it was the last. Null when no other project is open (back to the board).
 */
export function nextProject<T extends ProjectLike & { id: string; updatedAt: string }>(list: T[], closing: string): T | null {
	const order = groupProjects(list).flatMap((entry) => entry.items);
	const at = order.findIndex((item) => item.id === closing);
	if (at < 0) return order[0] ?? null;
	return order[at + 1] ?? order[at - 1] ?? null;
}
