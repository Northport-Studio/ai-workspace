export type ContainerStatus = "creating" | "draft" | "ready" | "done";
export type ContainerAgentState = "idle" | "running" | "awaiting_input" | "error";

export interface ContainerStatusInfo {
	/** Which case this is, for what a caller styles or words differently per case. */
	kind: "needs_input" | "setup_failed" | "error" | "stopped" | "creating" | "draft" | "working" | "done";
	label: string;
	tone: "accent" | "amber" | "green" | "red" | "muted";
	/** Position in Explore → Draft → Working → Done (0–3). */
	stageIndex: number;
}

const STAGE: Record<ContainerStatus, number> = { creating: 0, draft: 1, ready: 2, done: 3 };

/**
 * Label, tone and stage for a project, from its stage and what its agent is doing. The one place the labels live:
 * the sidebar row, the toolbar, the canvas card and Settings → Projects all read it, so they agree with the chat.
 * An in-progress label (WRITING SPEC, WORKING) is only given while a turn can still move: a turn that failed reads
 * ERROR, one that stopped short reads STOPPED. `direct`: the project skips the spec, so while it is created it is being set up.
 * A done project whose agent is at work again reads WORKING (it stays at the Done stage, which it falls back to).
 */
export function containerStatusInfo(status: ContainerStatus, options: { direct?: boolean; agentState: ContainerAgentState }): ContainerStatusInfo {
	const { direct = false, agentState } = options;
	const stageIndex = STAGE[status];
	if (status === "done") return agentState === "running" ? { kind: "working", label: "WORKING", tone: "accent", stageIndex } : { kind: "done", label: "DONE", tone: "green", stageIndex };
	if (agentState === "awaiting_input") return { kind: "needs_input", label: "NEEDS INPUT", tone: "amber", stageIndex };
	if (status === "creating") {
		if (agentState === "error") return { kind: "setup_failed", label: "SETUP FAILED", tone: "red", stageIndex };
		return { kind: "creating", label: direct ? "SETTING UP" : "WRITING SPEC", tone: "accent", stageIndex };
	}
	// A draft whose agent failed stays DRAFT: the stage is right and the spec pane says what went wrong.
	if (status === "draft") return { kind: "draft", label: "DRAFT", tone: "amber", stageIndex };
	if (agentState === "error") return { kind: "error", label: "ERROR", tone: "red", stageIndex };
	if (agentState === "idle") return { kind: "stopped", label: "STOPPED", tone: "muted", stageIndex };
	return { kind: "working", label: "WORKING", tone: "accent", stageIndex };
}
