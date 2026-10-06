import type { ChatActivity } from "../contract/agent.ts";

/** What a project's agent is doing right now, in words, for people who do not have the chat open. */
export interface AgentActivity {
	/** The step it is on: "Reading schema.ts". */
	text: string;
	/** The last few steps it finished, oldest first. */
	steps: string[];
	/** It has started writing spec.md. */
	writingSpec: boolean;
}

/** How many finished steps are kept beside the current one. The spec page shows them while the spec is drafted. */
export const ACTIVITY_STEPS = 5;

/** A step's label says what was done ("Read x"); while it runs, the line says what is being done. */
const PROGRESSIVE: [RegExp, string][] = [
	[/^Read /, "Reading "],
	[/^Wrote /, "Writing "],
	[/^Edited /, "Editing "],
	[/^Ran /, "Running "],
	[/^Searched /, "Searching "],
	[/^Fetched /, "Fetching "],
	[/^Updated the plan$/, "Updating the plan"],
	[/^Delegated: /, "Delegating: "],
];

/** One line for a step: its label, in the progressive while it is not finished. */
export function activityText(activity: Pick<ChatActivity, "label" | "done">): string {
	const label = activity.label.replace(/\s+/g, " ").trim().slice(0, 120);
	if (activity.done) return label;
	for (const [past, now] of PROGRESSIVE) if (past.test(label)) return label.replace(past, now).trimEnd();
	return label;
}

/** What goes before the command itself: `cd <dir> &&` / `cd <dir>;` and `NAME=value` assignments. */
const COMMAND_PREFIX = /^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*|[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)/;

/**
 * A line for a project's sidebar row: a command ("Ran …", "Running …") without the `cd <dir> &&` and the environment
 * in front of it, so "Running cd ~/workspace/x && bun test" reads "Running bun test". Null for a command that only
 * changes the folder. Other lines pass unchanged.
 */
export function rowActivityText(text: string): string | null {
	const run = /^(Ran|Running) /.exec(text);
	if (!run) return text;
	let command = text.slice(run[0].length).trim();
	for (let next = command.replace(COMMAND_PREFIX, ""); next !== command; next = command.replace(COMMAND_PREFIX, "")) command = next;
	if (/^cd(\s|$)/.test(command) && !/&&|;|\|/.test(command)) return null;
	if (!command.replace(/…$/, "").trim()) return null;
	return `${run[1]} ${command}`;
}

/** The step writes or edits the project's spec.md. */
export function writesSpec(activity: Pick<ChatActivity, "kind" | "label" | "detail">): boolean {
	if (activity.kind !== "edit") return false;
	return /(^|\/)spec\.md$/.test((activity.detail ?? "").trim()) || /\bspec\.md$/.test(activity.label.trim());
}

/** The activity after one more step event: the newest unfinished step is the line, finished ones move to `steps`. */
export function nextActivity(current: AgentActivity | null, step: ChatActivity): AgentActivity {
	const steps = current?.steps ?? [];
	const writingSpec = (current?.writingSpec ?? false) || writesSpec(step);
	if (!step.done) return { text: activityText(step), steps, writingSpec };
	const finished = activityText(step);
	return { text: current?.text ?? finished, steps: steps.at(-1) === finished ? steps : [...steps, finished].slice(-ACTIVITY_STEPS), writingSpec };
}

/** The same activity with no finished steps: a new working step (the next task of the plan) has begun. */
export function resetSteps(current: AgentActivity | null): AgentActivity | null {
	return current && { ...current, steps: [] };
}
