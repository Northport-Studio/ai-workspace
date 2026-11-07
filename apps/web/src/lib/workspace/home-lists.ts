/**
 * Home's two lists. Needs you: everything that waits on the person in one place, a project asking a question, a
 * spec waiting for review, a goal waiting for a decision, a project ready to review, each with its one action.
 * Recent files: what was opened or made lately, with its kind, who made it when that is known, and when.
 */
import type { HomeListRow, StatusTone } from "@yard/shared/ui";
import type { EntityRef } from "@yard/shared/entity";
import { AGENT_CATALOG } from "@yard/shared/contract";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import { projectGroup, projectStatus } from "./project-groups.ts";

const agentName = (provider: string | null | undefined): string | undefined => (provider ? (AGENT_CATALOG.find((agent) => agent.provider === provider)?.name ?? provider) : undefined);

type NeedsYou = { label: string; tone: StatusTone; action: string };

/** What a project needs from the person, and the button that does it; null when it needs nothing. */
export function projectNeed(container: Pick<ContainerDto, "status" | "agentState" | "flow" | "criteria" | "setup" | "unstarted"> & { repos?: ContainerDto["repos"] }): NeedsYou | null {
	const group = projectGroup(container);
	if (group === "needs_you") {
		const { kind } = projectStatus(container);
		if (kind === "setup_failed" || kind === "error") return { label: "Stopped with an error", tone: "danger", action: "Open" };
		return { label: "Asks a question", tone: "warn", action: "Answer" };
	}
	if (group === "review") return { label: "Ready to review", tone: "ok", action: "Review" };
	// A spec written and waiting: the project starts once it is reviewed.
	if (container.status === "draft" && container.flow === "spec" && !container.unstarted && container.agentState !== "running") return { label: "Spec waits for review", tone: "warn", action: "Review spec" };
	return null;
}

/** A goal waits for a decision while it says it needs the person, unless it is paused or met. */
export function goalNeeds(goal: Pick<GoalDto, "needsYou" | "waitingFor" | "state">): boolean {
	if (goal.state === "paused" || goal.state === "done" || goal.waitingFor === "met") return false;
	return goal.needsYou || !!goal.waitingFor;
}

/** Questions first, then specs and goals, then what is ready to review; newest first within each. */
const ORDER: Record<string, number> = { "Asks a question": 0, "Stopped with an error": 0, "Spec waits for review": 1, "Goal waits for a decision": 1, "Ready to review": 2 };

export function needsYouRows(
	containers: readonly ContainerDto[],
	goals: readonly GoalDto[],
	links: { project: (slug: string) => string; goal: (id: string) => string },
	open: (href: string) => void,
): HomeListRow[] {
	const rows: (HomeListRow & { at: string })[] = [];
	for (const container of containers) {
		if (container.closedAt) continue;
		const need = projectNeed(container);
		if (!need) continue;
		const href = links.project(container.slug);
		const ref: EntityRef = { kind: "project", id: container.slug, label: container.title };
		rows.push({ key: `project:${container.slug}`, ref, icon: "layers", label: container.title, href, status: { label: need.label, tone: need.tone }, who: agentName(container.agent?.provider), action: { label: need.action, onclick: () => open(href) }, data: { "data-home-row": container.slug }, at: container.updatedAt });
	}
	for (const goal of goals) {
		if (!goalNeeds(goal)) continue;
		const href = links.goal(goal.id);
		rows.push({ key: `goal:${goal.id}`, ref: { kind: "goal", id: goal.id, label: goal.title }, icon: "target", label: goal.title, href, status: { label: "Goal waits for a decision", tone: "warn" }, who: "Goal", action: { label: "Answer", onclick: () => open(href) }, data: { "data-home-row": goal.id }, at: goal.updatedAt });
	}
	return rows.sort((a, b) => (ORDER[a.status!.label] ?? 3) - (ORDER[b.status!.label] ?? 3) || b.at.localeCompare(a.at)).map(({ at: _, ...row }) => row);
}
