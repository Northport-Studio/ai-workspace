/**
 * The start composer's one line under the box: what starting does now, in the mode it is in, with the repository
 * and the agent it names. Goal mode keeps its own line (`GOAL_LINE`); refine needs none.
 */
import type { WorkMode } from "@yard/shared/ui";

export interface HintInput {
	mode: WorkMode;
	specFirst: boolean;
	/** The mode is the draft's own pick from the words. */
	modeAuto: boolean;
	text: string;
	/** The first repository's name, if one is in the context. */
	repo: string | null;
	/** The agent's name: "Claude Code". */
	agent: string | null;
}

export function hintOf({ mode, specFirst, modeAuto, text, repo, agent }: HintInput): string | null {
	const where = repo ?? "the repository you choose";
	const who = agent ?? "The agent";
	switch (mode) {
		case "work":
			if (specFirst) return `Project: writes a spec for you to review first, then works on a new branch of ${where} in its own container.`;
			if (text.trim()) return `Starts a project on a new branch of ${where}. ${who} builds it in its own container.`;
			return `Project: works on a new branch of ${where} in its own container. A question switches it to Ask.`;
		case "ask":
			return modeAuto ? `Ask was picked from what you wrote: ${who} reads ${repo ?? "what you added"} and answers. Nothing is changed.` : `Ask: ${who} reads ${repo ?? "what you added"} and answers. Nothing is changed.`;
		case "prototype":
			return "Prototype: draws screens on your product's own pages for people to comment on.";
		case "investigate":
			return "Research: finds out and writes what it found in a doc.";
		default:
			return null;
	}
}

/** The line of a draft. */
export function startHint(draft: { mode: WorkMode; specFirst: boolean; modeAuto: boolean; text: string; contextRepoIds: string[]; context: { kind: string; id: string; repoId?: string; label?: string }[]; agent: { provider: string | null; agents: { id: string; label: string }[] } }): string | null {
	const repoId = draft.contextRepoIds[0];
	const repo = repoId ? (draft.context.find((ref) => ref.kind === "repo" && (ref.repoId ?? ref.id) === repoId)?.label ?? null) : null;
	const provider = draft.agent.provider;
	const agent = provider ? (draft.agent.agents.find((entry) => entry.id === provider)?.label ?? null) : null;
	return hintOf({ mode: draft.mode, specFirst: draft.specFirst, modeAuto: draft.modeAuto, text: draft.text, repo, agent });
}
