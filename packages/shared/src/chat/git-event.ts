import type { ChatGitEvent } from "../contract/agent.ts";

/** What a git line in a project's chat says. Stored as the message text, so the chat log and the agent read the same. */
export function gitEventText(e: ChatGitEvent): string {
	const line = eventLine(e);
	return e.openCriteria ? `${line}. ${e.openCriteria}` : line;
}

function eventLine(e: ChatGitEvent): string {
	if (e.kind === "pushed") {
		const n = e.commits ?? 0;
		const commits = `${n} ${n === 1 ? "commit" : "commits"}`;
		return e.by ? `${e.by} pushed ${commits} to ${e.branch} (${e.repo})` : `${commits} pushed to ${e.branch} (${e.repo})`;
	}
	const pr = `PR #${e.number ?? "?"} in ${e.repo}`;
	if (e.kind === "pr_conflicting") return `${pr} has conflicts with ${e.base ?? "its base"}`;
	const verb = { pr_opened: "opened", pr_merged: "merged", pr_closed: "closed", pr_reopened: "reopened" }[e.kind];
	if (e.onGitHub) return `${pr} was ${verb} on GitHub${e.by ? ` by @${e.by}` : ""}`;
	return e.by ? `${e.by} ${verb} ${pr}` : `${pr} was ${verb}`;
}
