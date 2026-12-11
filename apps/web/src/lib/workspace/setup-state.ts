/**
 * What the workspace's setup screen says while it is set up, or after setup failed: what it waits on, whether it is
 * taking longer than usual, and which actions an owner gets (Retry setup, Reset workspace files, Workspace settings).
 */
import { APPROVAL_TIMEOUT_MS } from "@yard/shared/protocol";

/** After this long in setup the screen says it takes longer than usual, and owners may retry or reset (the API's `SETUP_STUCK_MS`). */
export const SETUP_STUCK_MS = 2 * 60_000;

/** How long the computer's owner has to approve a new workspace. */
const APPROVAL_MINUTES = Math.round(APPROVAL_TIMEOUT_MS / 60_000);

export interface SetupFacts {
	status: "provisioning" | "ready" | "error" | "archived";
	error: string | null;
	/** When the workspace last changed: setup started then, or was retried. */
	updatedAt: string;
	runnerName: string | null;
	runnerOnline: boolean;
	isOwner: boolean;
	/** The runner holds this workspace's setup until its owner approves it on the machine (local control). */
	waitingForOwner?: boolean;
	/** Whether the runner's owner approves new workspaces on the machine (`approved`, `ask`), when the runner says. */
	ownerApproves?: boolean;
	/** Who runs the computer, when it is someone's own. */
	ownerName?: string | null;
}

export interface SetupView {
	state: "provisioning" | "error";
	/** Setup waits for the computer's owner to approve the workspace there: the screen says what to do instead of only spinning. */
	waitingForOwner?: boolean;
	title: string;
	/** What it waits on, or why it failed. */
	detail: string;
	/** "Taking longer than usual" (setup only). */
	slow: boolean;
	/** Owner actions; empty for everyone else. */
	actions: ("retry" | "reset" | "settings")[];
}

export function setupView(facts: SetupFacts, now: number): SetupView | null {
	const runner = facts.runnerName ?? "its computer";
	if (facts.status === "error") {
		return { state: "error", title: "This workspace could not be set up", detail: facts.error ?? "The computer reported a failure while creating it.", slow: false, actions: facts.isOwner ? ["retry", "reset", "settings"] : [] };
	}
	if (facts.status !== "provisioning") return null;
	const since = Date.parse(facts.updatedAt);
	const slow = Number.isFinite(since) && now - since > SETUP_STUCK_MS;
	const title = `Setting up the workspace on ${runner}`;
	if (!facts.runnerOnline) return { state: "provisioning", title, detail: `Waiting for ${runner} to come online: setup goes on once it connects.`, slow, actions: slow && facts.isOwner ? ["settings"] : [] };
	if (facts.waitingForOwner) {
		const owner = facts.ownerName ? `its owner, ${facts.ownerName},` : "its owner";
		return {
			state: "provisioning",
			waitingForOwner: true,
			title: `Waiting for approval on ${runner}`,
			detail: `${runner} is set to ask ${owner} before a new workspace is put on it (Privacy & control in the Yard app). Open Yard on that computer and approve this workspace. Without an answer within ${APPROVAL_MINUTES} minutes, setup stops and can be retried.`,
			slow: false,
			actions: [],
		};
	}
	if (!slow) return { state: "provisioning", title, detail: "The workspace opens as soon as it is ready.", slow, actions: [] };
	const approval = facts.ownerApproves ? ` If Yard on ${runner} asks for approval (Privacy & control), approve the workspace there.` : "";
	return {
		state: "provisioning",
		title,
		detail: `This is taking longer than usual. ${runner} is still preparing the workspace's files (or bringing back missing ones); it fails with the reason after 10 minutes.${approval}${facts.isOwner ? " You can retry setup, or start its files again: repositories, projects and the canvas are kept." : " A workspace owner can retry it."}`,
		slow,
		actions: facts.isOwner ? ["retry", "reset", "settings"] : [],
	};
}
