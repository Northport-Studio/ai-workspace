/**
 * The changed-files notice of a monitor: its changed linked files as the notice lists them, and "Ask the agent to
 * check", which opens the chat with the monitor itself as context of the next message (a chip, "Flow: Sign in": the
 * API describes it to the agent with its steps and the files that changed) and a message about it ready to send.
 */
import type { MonitorSource } from "@yard/shared/contract";
import type { ChangedFile } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";

/** The linked files that changed (or are gone), with who changed them, when, and the commit. */
export function changedFiles(sources: readonly MonitorSource[], now = Date.now()): ChangedFile[] {
	return sources
		.filter((source) => source.changed || source.gone)
		.map((source) => ({ id: source.id, path: source.path, repo: source.repoFullName, author: source.commit?.author ?? null, when: source.commit?.at ? relativeTime(source.commit.at, now) : undefined, sha: source.commit?.sha.slice(0, 7), commitUrl: source.commit?.url ?? null, gone: source.gone }));
}

/** What the person asks the agent: the monitor by name and id, and each changed file with its commit. */
export function checkMessage(kind: "flow" | "cron" | "environment", monitor: { id: string; name: string; sources: readonly MonitorSource[] }): string {
	const noun = { flow: "flow", cron: "cron monitor", environment: "environment" }[kind];
	const show = { flow: `yard flow show ${monitor.id}`, cron: `yard cron show ${monitor.id}`, environment: "yard env list" }[kind];
	const files = monitor.sources.filter((source) => source.changed || source.gone).map((source) => `- ${source.path} in ${source.repoFullName}${source.gone ? " (deleted or moved)" : ""}${source.commit ? `, commit ${source.commit.sha.slice(0, 7)}${source.commit.author ? ` by ${source.commit.author}` : ""}` : ""}`);
	return [`Check the ${noun} "${monitor.name}" (${show}) against the changes to its linked files:`, ...files, `Read what changed and say whether the ${noun} still holds. If it does not, show me the change you propose before you apply it.`].join("\n");
}

/** The monitor as a chip in the chat's context line. */
export const monitorChip = (kind: "flow" | "cron" | "environment", monitor: { id: string; name: string }) => ({ id: monitor.id, label: `${{ flow: "Flow", cron: "Cron monitor", environment: "Environment" }[kind]}: ${monitor.name}` });

/** "Ask the agent to check": the workspace chat opens with the monitor as context and the message started, in this person's own chat. */
export function askAgentToCheck(session: WorkspaceSession, kind: "flow" | "cron" | "environment", monitor: { id: string; name: string; sources: readonly MonitorSource[] }): void {
	const text = checkMessage(kind, monitor);
	session.layout.setRightOpen(true);
	const tabs = session.chats.tabs(null);
	void (tabs.loaded ? Promise.resolve(true) : tabs.load()).then(() => {
		if (!tabs.mineId) return session.toast("Your chat in this workspace could not be opened.", "error");
		tabs.select(tabs.mineId);
		const chat = session.chats.controller(tabs.mineId, null);
		chat.draft = text;
		chat.monitors = [monitorChip(kind, monitor)];
	});
}
