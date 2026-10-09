import { api, unwrap } from "#lib/api.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { agentLine } from "#lib/state/containers.svelte.ts";
import type { ResourcesState } from "./resources.svelte.ts";

/**
 * The Projects tab: the open projects with what can be done to each, and the closed ones, which can be
 * reopened, deleted one by one, or all at once.
 */
export class ProjectsSettings {
	/** "Delete all closed projects" was pressed: the typed confirmation is open. */
	confirmingPurge = $state(false);
	purging = $state(false);
	purgeError = $state<string | null>(null);

	constructor(
		private readonly session: WorkspaceSession,
		private readonly resources: ResourcesState,
	) {}

	get open(): ContainerDto[] {
		return this.session.containers;
	}

	get closed(): ContainerDto[] {
		return this.session.containerState?.closed ?? [];
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	/** Deleting every closed project at once is for owners. */
	get canPurge(): boolean {
		return this.session.isOwner && this.session.runnerOnline;
	}

	isBusy(id: string): boolean {
		return !!this.session.containerState?.isBusy(id);
	}

	/** "agent running · step 2/5", "waiting for an answer", or nothing while it is idle. */
	agentText(container: ContainerDto): string {
		if (container.agentState === "awaiting_input") return "Agent waiting for an answer";
		if (container.agentState === "error") return "Agent stopped with an error";
		return agentLine(container) ?? "Agent idle";
	}

	/** Reads both lists and the disk again: the tab was opened, or something was deleted. */
	refresh(): void {
		void this.session.containerState?.loadClosed();
		void this.resources.refresh();
	}

	async stop(container: ContainerDto): Promise<void> {
		const projects = this.session.containerState;
		if (!projects) return;
		if (await projects.stop(container.id)) this.session.toast(`Stopped the agent of "${container.title}"`);
		else this.session.toast(projects.error ?? "The agent could not be stopped.", "error");
	}

	async reopen(container: ContainerDto): Promise<void> {
		const projects = this.session.containerState;
		if (!projects) return;
		if (await projects.reopen(container.id)) {
			this.session.toast(`Reopened "${container.title}"`);
			void this.resources.refresh();
		} else this.session.toast(projects.error ?? "The project could not be reopened.", "error");
	}

	/** Deletes every closed project for good. True when it went through. */
	async purge(): Promise<boolean> {
		const id = this.session.workspace?.id;
		if (!id) return false;
		this.purging = true;
		this.purgeError = null;
		try {
			const { deleted } = await unwrap(api.POST("/v1/workspaces/{ws}/containers/purge-closed", { params: { path: { ws: id } } }));
			this.confirmingPurge = false;
			this.session.toast(deleted === 1 ? "Deleted 1 closed project" : `Deleted ${deleted} closed projects`);
			await this.session.containerState?.loadClosed();
			void this.session.containerState?.loadChatLogs();
			void this.resources.refresh();
			return true;
		} catch (err) {
			this.purgeError = errorText(err);
			return false;
		} finally {
			this.purging = false;
		}
	}
}
