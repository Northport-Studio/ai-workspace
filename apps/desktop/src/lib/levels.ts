/** The three local control levels as the window names them (packages/shared/src/protocol/control.ts). */
export const LEVELS = [
	{ value: "ask", label: "Ask me first", note: "New workspaces, other people's terminals, turns and test runs, and agent sign-ins wait for you." },
	{ value: "approved", label: "Workspaces I approved", note: "New workspaces, other people's terminals and agent sign-ins wait for you. Agents work in approved workspaces without asking." },
	{ value: "org", label: "Anything my organization sends", note: "Everything Yard asks runs without asking you, as on a server." },
] as const;

export const APPROVAL_TEXT: Record<string, string> = {
	workspace: "wants to put a workspace on this computer",
	terminal: "wants to open a terminal",
	"agent-login": "wants to sign an agent in",
	turn: "wants to start an agent",
	tests: "wants to run tests",
	"remote-run": "wants to run a project on this computer",
};
