/*
 * Where a project stands, as its card in the sidebar (and a phone's sheet) shows it: the status, the repository and
 * branch, the plan's steps, the agent, the lines changed, the checks, the last update and who started it. Plain logic,
 * so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { AGENT_CATALOG } from "@yard/shared/contract";
import type { ProjectState, ProjectStateStep, StatusTone } from "@yard/shared/ui";
import { stepText, workingCaption } from "#lib/container/working-steps.ts";
import { projectStatus } from "./project-groups.ts";
import { relativeTime } from "./time.ts";

type ContainerDto = components["schemas"]["Container"];

const AGENT: Record<string, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };

/** The plan as steps: the progress file's, else the agent's own task list. */
export function projectSteps(container: Pick<ContainerDto, "progress" | "plan">): ProjectStateStep[] {
	const file = container.progress?.phases.flatMap((phase) => phase.steps) ?? [];
	if (file.length) return file.map((step) => ({ text: step.text, state: step.status === "done" ? "done" : step.status === "in_progress" ? "active" : step.status === "blocked" ? "blocked" : "todo" }));
	return (container.plan ?? []).map((step) => ({ text: stepText(step), state: step.status === "completed" ? "done" : step.status === "in_progress" ? "active" : "todo" }));
}

/** The checks in a word: a test run going or its last result, else the last `yard check`, else "Not run". */
export function projectChecks(container: Pick<ContainerDto, "testRuns" | "criteria">): { label: string; tone: StatusTone } {
	const runs = container.testRuns ?? [];
	const running = runs.find((run) => run.state === "running");
	if (running) return running.failed ? { label: `${running.failed} failing`, tone: "danger" } : { label: "Running", tone: "info" };
	const last = [...runs].filter((run) => run.endedAt).sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""))[0];
	const check = container.criteria?.lastCheck ?? null;
	// The newer of the last test run and the last check says it.
	if (last && (!check || (last.endedAt ?? "") >= check.at)) return last.state === "passed" ? { label: "Passed", tone: "ok" } : { label: last.failed ? `${last.failed} failing` : "Failing", tone: "danger" };
	if (check) return check.ok ? { label: "Passed", tone: "ok" } : { label: "Failing", tone: "danger" };
	return { label: "Not run", tone: "neutral" };
}

export function projectState(container: ContainerDto, now = Date.now()): ProjectState {
	const status = projectStatus(container);
	const repo = container.repos.find((r) => r.mode === "worktree") ?? container.repos[0];
	const caption = workingCaption(container) ?? container.progress?.lastAction ?? container.activity?.text ?? null;
	const provider = container.agent?.provider;
	return {
		title: container.title,
		status: { label: status.label, tone: status.tone },
		repo: repo ? { name: repo.slug, branch: repo.branch } : null,
		steps: projectSteps(container),
		agent: provider ? (AGENT[provider] ?? AGENT_CATALOG.find((one) => one.provider === provider)?.name ?? provider) : null,
		additions: container.additions,
		deletions: container.deletions,
		checks: projectChecks(container),
		update: caption ? { when: relativeTime(container.updatedAt, now) || "just now", text: caption } : null,
		started: container.createdBy ? { by: container.createdBy.name.split(" ")[0]!, when: relativeTime(container.createdAt, now) } : null,
	};
}
