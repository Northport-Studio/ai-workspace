/*
 * The confirms before a project is closed (archived, reopenable) or deleted for good, and the question about its
 * unmerged monitors: `session.closeRequest` / `session.deleteRequest` ask, `ProjectConfirms.svelte` draws them.
 */
import { goto } from "$app/navigation";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { agentAtWork } from "./progress.ts";

export const CLOSE_BODY = "It moves to Done on the Projects page, where its spec, its context and what it made stay readable and it can be reopened. Its worktrees and its box are removed until then.";
export const DELETE_BODY = "This cannot be undone: its files, worktrees and project shell are removed. Linked blocks stay on the workspace canvas. Open PRs are not affected.\nTo keep it, close it instead: a closed project is archived and can be reopened.";

/** Refusals the next press overrides (the API said why; the person confirms again). */
const FORCEABLE = new Set(["unpushed_changes", "runner_offline"]);

export class ProjectConfirms {
	/** The API refused to delete (unpushed work, the computer offline): its sentence, and the next press forces. */
	refusal = $state<string | null>(null); // ui-state: the confirm asks again, with the API's reason
	/** The API refused to close (worktree changes not on GitHub): its sentence, and the next press closes anyway. */
	closeRefusal = $state<string | null>(null); // ui-state: the confirm asks again, with the API's reason
	/** A project with open sub-projects: whether they close with it, or stay open a level up. */
	closeChildren = $state<"keep" | "close">("keep"); // ui-state: the dialog's choice

	readonly #session: () => WorkspaceSession;

	constructor(session: () => WorkspaceSession) {
		this.#session = session;
	}

	get session(): WorkspaceSession {
		return this.#session();
	}

	/** Open sub-projects of the project being closed. */
	get openChildren(): number {
		const closing = this.session.closeRequest;
		return closing && this.session.containerState ? this.session.containerState.childrenOf(closing.id).length : 0;
	}

	get closeBody(): string {
		const closing = this.session.closeRequest;
		const container = closing ? this.session.containerState?.byId(closing.id) : null;
		if (container && (agentAtWork(container) || container.agentState === "awaiting_input")) return `${CLOSE_BODY}\nThe agent is still working on it: closing stops the agent.`;
		return CLOSE_BODY;
	}

	/** The title of the project whose unmerged monitors are being asked about. */
	get outputsTitle(): string {
		const containers = this.session.containerState;
		const id = containers?.outputsQuestion?.id;
		if (!id || !containers) return "";
		return (containers.byId(id) ?? containers.closed.find((item) => item.id === id))?.title ?? "This project";
	}

	#workspaceHref(): string {
		const session = this.session;
		return `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`;
	}

	cancelDelete = (): void => {
		this.refusal = null;
		this.session.deleteRequest = null;
	};

	remove = async (): Promise<void> => {
		const session = this.session;
		const target = session.deleteRequest;
		const containers = session.containerState;
		if (!target || !containers) return;
		const ok = await containers.remove(target.id, this.refusal !== null);
		if (ok) {
			this.cancelDelete();
			// Its files go in the background; the project says "Deleting…" until they are gone.
			session.toast(`Deleting project "${target.title}"…`);
			if (session.view === target.slug) void goto(this.#workspaceHref());
		} else if (containers.errorCode && FORCEABLE.has(containers.errorCode)) {
			this.refusal = containers.error;
		} else {
			this.cancelDelete();
			// Asked about its unmerged monitors, the person chose neither: the project stays, nothing to say.
			if (containers.errorCode !== "outputs_cancelled") session.toast(containers.error ?? "The project could not be deleted.", "error");
		}
	};

	cancelClose = (): void => {
		this.closeRefusal = null;
		this.closeChildren = "keep";
		this.session.closeRequest = null;
	};

	close = async (): Promise<void> => {
		const session = this.session;
		const target = session.closeRequest;
		const containers = session.containerState;
		if (!target || !containers) return;
		const next = session.nextAfterClose(target.id);
		const children = this.openChildren ? this.closeChildren : undefined;
		const ok = await containers.close(target.id, this.closeRefusal !== null, children);
		if (ok) {
			this.cancelClose();
			session.containerClosed(target.slug, `Closed "${target.title}". It is under Done on the Projects page, to read or reopen.`, next);
		} else if (containers.errorCode === "unpushed_changes") {
			this.closeRefusal = containers.error;
		} else {
			this.cancelClose();
			if (containers.errorCode !== "outputs_cancelled") session.toast(containers.error ?? "The project could not be closed.", "error");
		}
	};
}
