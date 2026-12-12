/** A project's progress file as a frame reads it (`yard.project`): plain logic, tested on its own. */
import { tallySteps, type ProjectProgress } from "@yard/shared";
import type { FrameProject } from "@yard/shared/view";

/** The steps by phase (phases without steps left out), and how many of them are done. */
export function frameProgress(progress: ProjectProgress | null): FrameProject["progress"] {
	if (!progress) return null;
	const steps = progress.phases.flatMap((phase) => phase.steps);
	const tally = tallySteps(steps);
	return {
		state: progress.state,
		lastAction: progress.lastAction,
		updated: progress.updated,
		done: tally.done,
		total: tally.total,
		phases: progress.phases.filter((phase) => phase.steps.length).map((phase) => ({ title: phase.title, steps: phase.steps.map((step) => ({ text: step.text, status: step.status })) })),
	};
}

/** How many of a project's latest messages a frame gets, and how much of each. */
export const FRAME_CHAT_MAX = 6;
export const FRAME_CHAT_TEXT_MAX = 2000;
/** At most this many changed files. */
export const FRAME_CHANGES_MAX = 60;

type Message = { role: "user" | "agent" | "system"; author: { name: string } | null; text: string; createdAt: string; agent: { provider: string; model: string | null } | null; questions: { question: string }[] };

/** The latest messages of the project's chat, oldest first: what people and agents wrote (no system notes, nothing empty). */
export function frameChat(messages: readonly Message[], agentName: (provider: string) => string): FrameProject["chat"] {
	return messages
		.filter((m) => m.role !== "system" && (m.text.trim() || m.questions.length))
		.slice(-FRAME_CHAT_MAX)
		.map((m) => ({
			role: m.role === "user" ? ("user" as const) : ("agent" as const),
			who: m.role === "user" ? (m.author?.name ?? "Someone") : m.agent ? agentName(m.agent.provider) : "The agent",
			text: (m.text.trim() || m.questions.map((q) => q.question).join("\n")).slice(0, FRAME_CHAT_TEXT_MAX),
			at: m.createdAt,
		}));
}

/** The files each repository's branch changed from its base, by repository; deleted and renamed ones too. */
export function frameChanges(byRepo: readonly { repo: string; files: readonly { path: string; status: string; additions: number; deletions: number }[] }[]): FrameProject["changes"] {
	return byRepo.flatMap(({ repo, files }) => files.map((f) => ({ repo, path: f.path, status: f.status, additions: f.additions, deletions: f.deletions }))).slice(0, FRAME_CHANGES_MAX);
}
