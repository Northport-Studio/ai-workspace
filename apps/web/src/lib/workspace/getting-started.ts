/**
 * Getting started, one of each: the ten steps of a workspace's guide in their three groups, with their words. What is
 * done comes from the API (`workspace.quickStart.steps`); this only says how each row reads and which one button it has.
 */
import type { Workspace } from "@yard/shared/contract";
import type { GuideGroup, GuideRow } from "@yard/shared/ui";

export type GuideSteps = Workspace["quickStart"]["steps"];
export type GuideStep = keyof GuideSteps;
/** What the request field can be opened for from the guide. */
export type GuideRequestKind = "work" | "spec" | "prototype" | "investigate";

export const GUIDE_REQUESTS: readonly GuideRequestKind[] = ["work", "spec", "prototype", "investigate"];

/** The steps that need the runner: with it offline their buttons are off. */
const NEEDS_RUNNER: readonly GuideStep[] = ["repo", "work", "spec", "prototype", "investigate"];

export interface GuideFacts {
	/** The person may change the workspace: a viewer gets no buttons. */
	canAct: boolean;
	/** The runner is there, so docs and projects can be changed. */
	runnerOnline: boolean;
	/** What the workspace's docs are called, where context goes. */
	docs: string;
	/** A connected repository's full name, when one is known. */
	repo?: string | null;
	/** A database is connected already: what is missing is a stat. */
	hasSource?: boolean;
	/** The step whose place is being opened. */
	busy?: GuideStep | null;
}

export function guideGroups(steps: GuideSteps, facts: GuideFacts): GuideGroup[] {
	const row = (id: GuideStep, title: string, text: string, action: string): GuideRow => ({ id, title, text, done: steps[id], action });
	const groups: GuideGroup[] = [
		{
			id: "bring",
			title: "Bring things in",
			rows: [
				row("repo", "Connect a repository", `${steps.repo ? `${facts.repo || "A repository"} is connected. ` : ""}Agents work in their own branch, never on main.`, "Add a repository"),
				row("context", "Add context", `${steps.context ? "Your docs hold context. " : ""}Notes, screenshots, documents and links are what you point an agent at.`, `Open ${facts.docs}`),
				row("invite", "Invite someone", "Everyone sees the same docs and projects, and can comment and start work.", "Invite"),
			],
		},
		{
			id: "ask",
			title: "Ask for something",
			note: "The same field every time. You choose what comes back.",
			rows: [
				row("work", "Work now", "A fix or a small change. An agent starts at once in its own branch.", "Start a small change"),
				row("spec", "Write a spec", "A larger change. You get a plan to edit before any code is written.", "Plan a project"),
				row("prototype", "Prototype", "Something new. You get screens to review and comment on.", "Mock a screen"),
				row("investigate", "Research project", "A question about the code. The answer is a doc of its own, with a chat to go on.", "Ask a question"),
			],
		},
		{
			id: "keep",
			title: "Keep it running",
			rows: [
				row("monitor", "Add a monitor", "A health check, or a flow of API calls, on a schedule.", "Add a check"),
				row("numbers", "Read your numbers", "Stats and charts from your database. Personal fields stay away from the AI.", facts.hasSource ? "Open Insights" : "Add a source"),
				row("app", "Host an app", "Run what a repository contains on your runner, at an address of its own.", "Add an app"),
			],
		},
	];
	// Only the first open step has the primary button; a done step has no button, and neither has anyone who may not act.
	const next = groups.flatMap((group) => group.rows).find((r) => !r.done)?.id ?? null;
	for (const group of groups) {
		group.rows = group.rows.map((r) => {
			if (r.done || !facts.canAct) return { id: r.id, title: r.title, text: r.text, done: r.done };
			return { ...r, primary: r.id === next, busy: facts.busy === r.id, disabled: !facts.runnerOnline && NEEDS_RUNNER.includes(r.id as GuideStep) };
		});
	}
	return groups;
}
