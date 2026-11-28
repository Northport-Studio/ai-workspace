/**
 * What a project's terminal panel shows while the project is set up: "still being set up" while it is, or "Setup
 * failed: <reason>" with Retry once it failed. Null once the project is set up (the terminal opens).
 */
export type TerminalSetup = { state: "setting-up"; message: string } | { state: "failed"; message: string } | null;

export function terminalSetup(project: { status: string; agentState: string; error: string | null } | null): TerminalSetup {
	if (!project || project.status !== "creating") return null;
	if (project.agentState === "error") return { state: "failed", message: `Setup failed: ${project.error ?? "the project could not be set up."}` };
	return { state: "setting-up", message: "This project is still being set up. Its terminal opens when it is ready." };
}
