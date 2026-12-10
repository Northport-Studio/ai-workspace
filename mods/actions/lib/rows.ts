/**
 * An action as the rows of the Actions page and the sidebar draw it: its icon, kind line, badges and last run. Pure.
 */
import type { ActionSummary } from "@yard/shared/contract";
import type { ActionBadgeKind, IconName } from "@yard/shared/ui";
import { commitLine, kindLine, lastRunChip, triggerIcon, triggerText } from "./format.ts";

/** A workflow's icon, a form's, a schedule's, a script's. */
export function actionIcon(action: Pick<ActionSummary, "kind" | "triggers" | "inputs">): IconName {
	if (action.kind === "workflow") return "workflow";
	if (action.triggers.some((t) => t.kind === "schedule")) return "clock";
	if (action.inputs.length) return "list";
	return "terminal";
}

/** Script only, or "Agent step" / "N agent steps"; and "N approval(s)". */
export function badgesOf(action: Pick<ActionSummary, "agentSteps" | "approvals" | "stepCount">): { kind: ActionBadgeKind; label?: string }[] {
	const badges: { kind: ActionBadgeKind; label?: string }[] = [];
	if (action.agentSteps < action.stepCount || action.agentSteps === 0) badges.push({ kind: "script" });
	if (action.agentSteps > 0) badges.push({ kind: "agent", label: action.agentSteps === 1 ? "Agent step" : `${action.agentSteps} agent steps` });
	if (action.approvals > 0) badges.push({ kind: "approval", label: `${action.approvals} approval${action.approvals === 1 ? "" : "s"}` });
	return badges;
}

export const actionHref = (base: string, action: Pick<ActionSummary, "slug">, tab?: string): string => `${base}/actions/${encodeURIComponent(action.slug)}${tab ? `?tab=${tab}` : ""}`;

/** What `ActionRow` takes about the action itself. */
export function rowOf(action: ActionSummary, base: string, now = Date.now()) {
	return {
		title: action.title,
		href: actionHref(base, action),
		icon: actionIcon(action),
		line: [kindLine(action), action.description.split("\n")[0]].filter(Boolean).join(" · "),
		commit: commitLine(action),
		trigger: { icon: triggerIcon(action.triggers, action.inputs.length > 0), text: triggerText(action) },
		badges: badgesOf(action),
		lastRun: lastRunChip(action, now),
	};
}
