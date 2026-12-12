/**
 * What the project's next-step bar says and offers, in every state a project can be in: writing its spec, a spec to
 * review, the agent at work, waiting for an answer, stopped (failed, finished, signed out, signed in again), and each
 * step of a done project's road (`doneBar`). Plain logic, so it is tested on its own; one primary button at most.
 */
import type { components } from "@yard/shared/client";
import { baseName } from "#lib/container/git-ladder.ts";
import type { DoneBar } from "#lib/container/done-bar.ts";
import { startSentence } from "#lib/container/project-page.ts";

type Container = components["schemas"]["Container"];

export interface NextStepAction {
	id: string;
	label: string;
	primary?: boolean;
	danger?: boolean;
	loading?: boolean;
	reason?: string;
	pending?: boolean;
	more?: { id: string; label: string }[];
	href?: string;
}

export interface NextStepView {
	/** For tests and styles: which state this is. */
	state: "watching" | "draft" | "working" | "needs-input" | "finished" | "signed-out" | "signed-in-again" | "stopped" | "done" | "creating" | "setup-failed";
	where?: string;
	head?: string;
	text?: string;
	/** What the header says in a few plain words ("Push, then open pull requests"); `head` and `text` are its tooltip. */
	note?: string;
	working?: boolean;
	failing?: boolean;
	tone?: "default" | "danger" | "warn" | "ok";
	actions: NextStepAction[];
}

export interface NextStepFacts {
	container: Pick<Container, "status" | "agentState" | "error" | "repos">;
	canEdit: boolean;
	/** The agent or something it left running is at it. */
	working: boolean;
	/** What it is at, in a line. */
	barText: string;
	failing: boolean;
	/** Every step of the progress file is done, but the project was not marked done. */
	finished: boolean;
	signedOut: boolean;
	signedInAgain: boolean;
	/** "Sign in again" opens a dialog here; without it, a link to Account. */
	starting: boolean;
	done: DoneBar;
	/** A repository the project's setup waits on, still cloning (`northport/game`), or null. */
	waitingOn?: string | null;
	/** "Resolve conflicts" was pressed: the base is fetched and the agent asked, or the agent was asked and has not started yet. */
	resolving?: boolean;
	/** The step the agent suggests next (`next_step` of its progress file), or null. */
	suggested?: string | null;
	/** A prototype of the project has open comments for its next round: "Refine with N comments" is offered. */
	refine?: { count: number; loading?: boolean } | null;
}

/**
 * The done bar's steps after which nothing is left for git to do, so the bar would only offer "Close project": there
 * the agent's suggested step leads instead. Every other step is the state's own (commit, push, resolve, merge) and wins.
 */
const OPEN_ENDED: ReadonlySet<DoneBar["kind"]> = new Set(["no-repo", "no-commits"]);

/** The bar's id for the agent's suggested step: pressing it sends its words to the agent. */
export const SUGGESTED = "suggested";

/** The bar's id for "Refine with N comments": the prototype's open comments go to the agent for its next round. */
export const REFINE = "refine";

/** "Refine with 1 comment", "Refine with 3 comments": the words the Screens tab's button uses too. */
export function refineLabel(count: number): string {
	return count === 1 ? "Refine with 1 comment" : `Refine with ${count} comments`;
}

/**
 * The agent's suggested step while it still stands: none once a message went to the agent after the progress file was
 * last saved (`updated`), since the conversation has moved on and a step the agent forgot to take out would be stale.
 * Without a valid `updated` there is nothing to compare, so the step stays.
 */
export function freshSuggestion(step: string | null | undefined, updated: string | null | undefined, lastSentAt: string | null | undefined): string | null {
	const text = step?.trim();
	if (!text) return null;
	const saved = updated ? Date.parse(updated) : Number.NaN;
	const sent = lastSentAt ? Date.parse(lastSentAt) : Number.NaN;
	return Number.isNaN(saved) || Number.isNaN(sent) || sent <= saved ? text : null;
}

/** `project/x into main`: the first branch, and where it goes. */
export function whereLine(repos: Pick<Container["repos"][number], "mode" | "branch" | "base" | "worktreeRemoved">[]): string | undefined {
	const repo = repos.find((one) => one.mode === "worktree" && !one.worktreeRemoved);
	return repo ? `${repo.branch} into ${baseName(repo.base)}` : undefined;
}

export function nextStep(facts: NextStepFacts): NextStepView {
	const { container, canEdit, working, barText, failing, finished, signedOut, signedInAgain, starting, done } = facts;
	const where = whereLine(container.repos);
	const refine: NextStepAction | null = facts.refine && facts.refine.count > 0 ? { id: REFINE, label: refineLabel(facts.refine.count), primary: true, loading: facts.refine.loading } : null;
	// Setup failed: why, for everyone, and the way on for whoever may act. Never "writing the spec".
	if (container.status === "creating" && container.agentState === "error") {
		return { state: "setup-failed", where, head: "Setup failed", text: container.error ?? "The project could not be set up.", tone: "danger", actions: canEdit ? [{ id: "close", label: "Close" }, { id: "retry-setup", label: "Retry setup", primary: true }] : [] };
	}
	if (!canEdit) return working ? { state: "watching", where, head: "Agent working", text: barText, working: true, failing, actions: [] } : { state: "watching", where, actions: [] };
	if (container.status === "creating") return { state: "creating", where, text: facts.waitingOn ? `Waiting for ${facts.waitingOn} to finish cloning.` : "The agent is writing the spec.", working: true, actions: [] };
	if (working) return { state: "working", where, head: "Agent working", text: barText, working: true, failing, actions: [{ id: "stop", label: "Stop", danger: true }] };
	if (container.status === "draft") {
		// Comments on a prototype wait for their round: refining leads, Start work stays beside it.
		if (refine) return { state: "draft", head: "Comments to refine", text: `The prototype has open comments for its next round. ${startSentence(container.repos)}`, actions: [{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", loading: starting }, refine] };
		return { state: "draft", text: startSentence(container.repos), actions: [{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", primary: true, loading: starting }] };
	}
	if (container.agentState === "awaiting_input" && (container.status === "ready" || container.status === "done")) {
		// Merge stays the step, locked with the reason beside it; answering is in the chat (or Answer the agent behind the chevron).
		return { state: "needs-input", where, head: "Needs your input", text: "Answer the agent's questions in the chat.", tone: "warn", actions: [{ id: "merge", label: "Merge", primary: true, reason: "Answer the question to merge" }, { id: "answer", label: "Answer the agent" }, { id: "stop", label: "Stop", danger: true }] };
	}
	if (container.status === "ready") {
		if (finished) return { state: "finished", where, head: "Every step is done", text: "but the project was not marked done", actions: [{ id: "back", label: "Back to draft" }, { id: "start", label: "Resume", loading: starting }, { id: "mark-done", label: "Mark done", primary: true }] };
		if (signedInAgain) return { state: "signed-in-again", where, head: "Signed in again", text: "Try again carries the work on.", tone: "ok", actions: [{ id: "back", label: "Back to draft" }, { id: "mark-done", label: "Mark done" }, { id: "start", label: "Try again", primary: true, loading: starting }] };
		if (signedOut) {
			return {
				state: "signed-out",
				where,
				head: "The agent account needs signing in again",
				text: container.error ?? "before every step was finished",
				tone: "danger",
				actions: [{ id: "back", label: "Back to draft" }, { id: "mark-done", label: "Mark done" }, { id: "start", label: "Resume", loading: starting }, { id: "sign-in", label: "Sign in again", primary: true }],
			};
		}
		return {
			state: "stopped",
			where,
			head: container.agentState === "error" ? "The agent stopped with an error" : "The agent stopped",
			text: container.error ?? "before every step was finished",
			tone: "danger",
			actions: [{ id: "back", label: "Back to draft" }, { id: "mark-done", label: "Mark done" }, { id: "start", label: container.agentState === "error" ? "Retry" : "Resume", primary: true, loading: starting }],
		};
	}
	const actions = done.actions.map((action): NextStepAction => {
		// Fetching the base and asking the agent takes a while: the button says so until the agent's turn shows.
		if (action.id === "resolve" && facts.resolving) return { id: action.id, label: "Resolving…", primary: action.primary, pending: true };
		return { id: action.id, label: action.label, primary: action.primary, reason: action.reason, pending: action.pending, more: action.more };
	});
	const suggested = facts.suggested?.trim();
	if (refine) {
		// Nothing left for git: the comments' round leads, before the agent's own suggestion. Otherwise git's step keeps
		// the lead and Refine stands beside it.
		if (OPEN_ENDED.has(done.kind)) {
			const rest = [...actions.map((action) => ({ ...action, primary: false })), ...(suggested ? [{ id: SUGGESTED, label: suggested }] : [])];
			return { state: "done", where, head: "Next step", text: `The prototype has open comments. Pressing it sends them to the agent for the next round. ${done.text}`, note: "Comments to refine", tone: "ok", actions: [...rest, refine] };
		}
		return { state: "done", where, head: done.head, text: done.text, note: doneNote(done), tone: "ok", actions: [{ ...refine, primary: false }, ...actions] };
	}
	if (suggested && OPEN_ENDED.has(done.kind)) {
		// The agent's step leads; Close project and the rest stay as plain buttons beside it.
		const rest = actions.map((action) => ({ ...action, primary: false }));
		return { state: "done", where, head: "Next step", text: `The agent suggests: ${suggested}. Pressing it asks the agent to go on. ${done.text}`, note: "Suggested by the agent", tone: "ok", actions: [...rest, { id: SUGGESTED, label: suggested, primary: true }] };
	}
	return { state: "done", where, head: done.head, text: done.text, note: doneNote(done), tone: "ok", actions };
}

/** A done project's step in a few words, for the header: the sentence of `done.text` is its tooltip. */
export function doneNote(done: Pick<DoneBar, "kind" | "head">): string {
	const NOTES: Record<DoneBar["kind"], string> = {
		"no-repo": "Nothing to push",
		"no-commits": "Nothing to push",
		operation: "Finish the merge or rebase first",
		uncommitted: "Commit the changes to push them",
		push: done.head === "Done" ? "Push, then open pull requests" : "Push the new commits",
		conflict: "Resolve the conflicts to merge",
		checking: "GitHub is checking the pull requests",
		"open-prs": "Open pull requests for review",
		review: "Merge when it is approved",
		"criteria-open": "Criteria are still open",
		merged: "Merged",
		queued: done.head,
		"queue-failed": done.head,
	};
	return NOTES[done.kind];
}

/** Where "Sign in again" goes: the agent's sign-in dialog on this page, or Account → Agents over this page. Never another page. */
export type SignInTarget = { kind: "dialog"; provider: string; accountId: string | null } | { kind: "account" };

/**
 * The order "Sign in again" goes down: the account the bar saw refused; else, with the page's sign-in there, an
 * account that is signed out now (the project's agent first), else that agent's own sign-in; else the Account dialog.
 */
export function signInTarget(facts: {
	/** The page's sign-in dialog is there (the chat sidebar registered it). */
	canSignInHere: boolean;
	refused: { id: string; provider: string }[] | null;
	accounts: { id: string; provider: string; status: string; auth: string }[];
	/** The agent the project runs with. */
	provider: string | null;
}): SignInTarget {
	if (!facts.canSignInHere) return { kind: "account" };
	const refused = facts.refused?.[0];
	if (refused) return { kind: "dialog", provider: refused.provider, accountId: refused.id };
	const expired = facts.accounts.filter((a) => a.status === "expired" && a.auth === "login");
	const account = expired.find((a) => a.provider === facts.provider) ?? expired[0];
	if (account) return { kind: "dialog", provider: account.provider, accountId: account.id };
	if (facts.provider) return { kind: "dialog", provider: facts.provider, accountId: null };
	return { kind: "account" };
}
