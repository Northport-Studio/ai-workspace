/*
 * Where a prototype stands, said in one word on its page: still being made, in review, made into a spec, in a
 * project, or done. Plain logic, decided from the facts alone, so it can be tested on its own.
 */
import type { PrototypeStage } from "@yard/shared/ui";
import type { CanvasProject } from "#lib/canvas/host.ts";

type StageProject = Pick<CanvasProject, "slug" | "title" | "state" | "statusLabel" | "tone">;

export interface StageFacts {
	/** The newest round in; 0 while the first one is being made. */
	round: number;
	/** The round being made after a refine, if one is. */
	making: number | null;
	/** The agent asked and waits for an answer: how many questions (0 when it does not say). Null when it does not wait. */
	asking?: number | null;
	/** The agent's turn stopped with an error before the round was in. */
	stopped?: boolean;
	/** Open comments the next Refine would send. */
	comments: number;
	/** Specs linked to it that no project was made from yet. */
	specs: number;
	/** The projects made from it or linking it, open and closed. */
	projects: readonly StageProject[];
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const quoted = (projects: readonly StageProject[]): string => projects.map((p) => `"${p.title || "Project"}"`).join(", ");

/**
 * A project wins: once one is made from the prototype, that is what matters, and while any is still going it is "In a
 * project" (its status said beside it); once every one is done, "Done". Without one, a spec says "Spec written", then
 * an agent that waits for an answer ("Needs you") or stopped ("Stopped"), then a round being made, then "In review"
 * with the comments that wait for Refine.
 */
export function prototypeStage(facts: StageFacts): PrototypeStage {
	const active = facts.projects.filter((p) => p.state === "active");
	if (active.length === 1) {
		const project = active[0]!;
		return { label: "In a project", tone: project.tone ?? "info", detail: `${project.title || "Project"} · ${project.statusLabel}`, target: `project:${project.slug}` };
	}
	if (active.length > 1) return { label: `In ${active.length} projects`, tone: "info", detail: quoted(active) };
	if (facts.projects.length === 1) {
		const project = facts.projects[0]!;
		return { label: "Done", tone: "ok", detail: `${project.title || "Project"} · ${project.statusLabel}`, target: `project:${project.slug}` };
	}
	if (facts.projects.length > 1) return { label: "Done", tone: "ok", detail: `in ${plural(facts.projects.length, "project")}: ${quoted(facts.projects)}` };
	if (facts.specs > 0) return { label: "Spec written", tone: "neutral", detail: "No project made from it yet" };
	const next = facts.round < 1 ? 1 : (facts.making ?? facts.round + 1);
	if (facts.asking != null) return { label: "Needs you", tone: "warn", detail: `${facts.asking ? plural(facts.asking, "question") : "A question"} to answer in its chat before round ${next}` };
	if (facts.stopped) return { label: "Stopped", tone: "danger", detail: `Round ${next} was not made · open its log to see why` };
	if (facts.round < 1) return { label: "Making round 1", tone: "info", detail: "The agent captures the page and applies the change" };
	if (facts.making) return { label: `Making round ${facts.making}`, tone: "info", detail: "The agent is at work on the next round" };
	if (facts.comments > 0) return { label: "In review", tone: "warn", detail: `${plural(facts.comments, "comment")} to send with Refine` };
	return { label: "In review", tone: "neutral", detail: "No open comments · comment, refine, or start work" };
}
