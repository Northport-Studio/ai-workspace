/**
 * Local control's rules (docs/runner.md → Trust model): for one call the API sends, whether it runs, waits for the
 * machine's owner, or is refused. Pure, so every rule is tested without a link; `local-control.ts` applies it.
 */
import { CONTROL_ERRORS, type ControlLevel, PLACES_WORKSPACE, type RequestedBy, STARTS_WORK } from "@yard/shared/protocol";

export interface ControlState {
	level: ControlLevel;
	paused: boolean;
	/** Workspaces the owner allowed on this machine. */
	approved: ReadonlySet<string>;
	/** Workspaces the owner took off this machine: everything for them is refused. */
	blocked: ReadonlySet<string>;
	/** The person this machine belongs to, as saved on it when the desktop app signed in. Null: nobody counts as owner. */
	owner: RequestedBy | null;
	/** Approvals the owner gave for this process's lifetime: `<kind>:<workspace>:<user>`. */
	remembered: ReadonlySet<string>;
}

export type AskKind = "workspace" | "terminal" | "agent-login" | "turn" | "tests";

export type Decision = { allow: true } | { allow: false; code: string; message: string } | { ask: AskKind; workspaceId: string | null; key: string };

/** The workspace a call is about, wherever its params name it. */
export function callWorkspace(params: unknown): string | null {
	const p = (params ?? {}) as { workspaceId?: unknown; root?: { workspaceId?: unknown }; from?: { workspaceId?: unknown }; to?: { workspaceId?: unknown } };
	for (const id of [p.workspaceId, p.root?.workspaceId, p.from?.workspaceId, p.to?.workspaceId]) if (typeof id === "string") return id;
	return null;
}

/** Who started a call, when the API said. */
export function callRequester(params: unknown): RequestedBy | null {
	const by = (params as { requestedBy?: unknown } | null)?.requestedBy as RequestedBy | undefined;
	return by && typeof by.userId === "string" ? by : null;
}

const ALLOW: Decision = { allow: true };

export function decide(name: string, params: unknown, state: ControlState): Decision {
	// Pause holds at every level, `org` too: it is the owner's "stop" on their own machine.
	if (state.paused && STARTS_WORK.has(name)) return { allow: false, code: CONTROL_ERRORS.paused, message: "The owner of this computer paused it: nothing new starts until they resume it." };
	if (state.level === "org") return ALLOW;

	const workspaceId = callWorkspace(params);
	if (workspaceId && state.blocked.has(workspaceId)) return { allow: false, code: CONTROL_ERRORS.blocked, message: "The owner of this computer removed this workspace from it." };

	if (PLACES_WORKSPACE.has(name) && workspaceId && !state.approved.has(workspaceId)) return { ask: "workspace", workspaceId, key: `workspace:${workspaceId}` };

	const by = callRequester(params);
	const isOwner = !!by && !!state.owner && by.userId === state.owner.userId;
	const ask = (kind: AskKind): Decision => {
		const key = `${kind}:${workspaceId ?? ""}:${by?.userId ?? "unknown"}`;
		return state.remembered.has(key) ? ALLOW : { ask: kind, workspaceId, key };
	};

	if (name === "agent.login") return ask("agent-login");
	if (name === "pty.open" && !isOwner) {
		// A sign-in's own terminal (`login-<id>`) belongs to an `agent.login` the owner answered already.
		const terminalId = (params as { terminalId?: unknown }).terminalId;
		if (typeof terminalId === "string" && terminalId.startsWith("login-")) return ALLOW;
		return ask("terminal");
	}
	if (state.level === "ask" && !isOwner) {
		if (name === "agent.turn" || name === "agent.terminal") return ask("turn");
		if (name === "tests.run") return ask("tests");
	}
	return ALLOW;
}
