import { z } from "zod";

/**
 * Local control (docs/runner.md → Trust model): what the owner of a runner's machine lets the API do there. The level
 * is set on the machine only (`yard runner config set control`, the desktop app); no RPC method or API route changes
 * it. The runner says which level it is at and whether it is paused, so the web app can explain a refused call.
 *
 * - `org`: everything the API sends runs (how runners worked before local control; the CLI's default).
 * - `approved`: a workspace runs here only once the owner approved it; terminals of other people and agent sign-ins
 *   wait for the owner (the desktop app's default).
 * - `ask`: as `approved`, and agent turns and test runs started by someone other than the owner wait too.
 */
export const ControlLevel = z.enum(["ask", "approved", "org"]);
export type ControlLevel = z.infer<typeof ControlLevel>;

/** Who started a call, as the API says. Asserted by the API, not proven: a forged one is the follow-up (signed commands). */
export const RequestedBy = z.object({ userId: z.string().min(1).max(64), name: z.string().max(120) });
export type RequestedBy = z.infer<typeof RequestedBy>;

/**
 * What the runner reports about its local control: in `runner.info` and the `runner.control` event. `waiting`: the
 * workspaces whose setup waits on the machine for the owner to approve them (a new workspace at `approved` or `ask`),
 * so the web app can say so instead of a plain spinner. Left out by runners from before it.
 */
export const RunnerControlState = z.object({ level: ControlLevel, paused: z.boolean(), waiting: z.array(z.string()).optional() });
export type RunnerControlState = z.infer<typeof RunnerControlState>;

/** How long a call waits on the machine for the owner to answer before it fails with `needs_owner_approval`. */
export const APPROVAL_TIMEOUT_MS = 5 * 60_000;

/** Error codes a runner answers with when local control refuses a call. */
export const CONTROL_ERRORS = {
	/** The owner did not approve in time, or said no. */
	needsApproval: "needs_owner_approval",
	/** The owner paused this computer: nothing new starts. */
	paused: "runner_paused",
	/** The owner removed this workspace from the computer's allowlist. */
	blocked: "workspace_blocked_by_owner",
} as const;

/** Methods and streams that start work: refused while paused. Files stay readable. */
export const STARTS_WORK = new Set(["agent.turn", "agent.terminal", "pty.open", "tests.run", "monitor.run", "automations.run", "box.ensure", "container.create", "preview.open", "insight.query"]);

/** Calls that put a workspace on the machine: at `approved` and `ask`, only for an approved workspace. */
export const PLACES_WORKSPACE = new Set(["workspace.provision", "workspace.restore", "workspace.unarchive", "workspace.recover"]);

/** Calls whose wait for the owner the API must allow for (its timeout is at least the approval's). */
export const OWNER_GATED = new Set([...PLACES_WORKSPACE, "pty.open", "agent.login", "agent.turn", "agent.terminal", "tests.run"]);

/** The message the web app shows for a code from `CONTROL_ERRORS`, or null for any other code. */
export function controlErrorText(code: string): string | null {
	if (code === CONTROL_ERRORS.needsApproval) return "Waiting for the owner of this computer to approve. Ask them to open Yard on it.";
	if (code === CONTROL_ERRORS.paused) return "Paused by its owner: nothing new starts on this computer until they resume it.";
	if (code === CONTROL_ERRORS.blocked) return "The owner of this computer removed this workspace from it.";
	return null;
}
