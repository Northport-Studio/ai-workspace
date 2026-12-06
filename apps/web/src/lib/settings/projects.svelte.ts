import { api, unwrap } from "#lib/api.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { agentLine } from "#lib/state/containers.svelte.ts";
import type { ResourcesState } from "./resources.svelte.ts";

const DAY = 24 * 3600_000;

/** How long closed projects are kept: a few days up to the most the API takes (30), or until someone deletes them. */
/** Workspace settings → Projects → Checkout. */
export const CHECKOUT_CHOICES = [
	{ value: "worktree", label: "Worktree" },
	{ value: "direct", label: "The repository's own checkout" },
];

export const RETENTION_CHOICES = [
	{ value: "1", label: "Delete after 1 day" },
	{ value: "3", label: "Delete after 3 days" },
	{ value: "7", label: "Delete after 7 days" },
	{ value: "14", label: "Delete after 14 days" },
	{ value: "30", label: "Delete after 30 days" },
	{ value: "never", label: "Keep until deleted by hand" },
];

/**
 * The Projects tab: the open projects with what can be done to each, and the closed ones, which can be
 * reopened, deleted one by one, or all at once.
 */
export class ProjectsSettings {
	/** "Delete all closed projects" was pressed: the typed confirmation is open. */
	confirmingPurge = $state(false);
	purging = $state(false);
	purgeError = $state<string | null>(null);
	/** The retention picked is being saved. */
	savingRetention = $state(false);
	/** The checkout picked is being saved. */
	savingCheckout = $state(false);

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

	/** What a new project gets for each repository: a worktree (the default), or the repository's own checkout. */
	get checkoutMode(): "worktree" | "direct" {
		return this.session.workspace?.checkoutMode ?? "worktree";
	}

	/** Saved at once (owners only). Projects made before keep the checkout they were made with. */
	async setCheckout(value: string): Promise<void> {
		const mode = value === "direct" ? "direct" : "worktree";
		if (mode === this.checkoutMode) return;
		this.savingCheckout = true;
		try {
			await this.session.update({ checkoutMode: mode });
			this.session.toast(mode === "direct" ? "New projects work in the repository's own checkout" : "New projects get a worktree");
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.savingCheckout = false;
		}
	}

	/** Days a closed project is kept before it is deleted for good; null keeps them. */
	get retentionDays(): number | null {
		return this.session.workspace?.closedProjectRetentionDays ?? null;
	}

	/** Saved at once (owners only): the tab has no Save button. */
	async setRetention(value: string): Promise<void> {
		const days = value === "never" ? null : Number(value);
		if (days === this.retentionDays) return;
		this.savingRetention = true;
		try {
			await this.session.update({ closedProjectRetentionDays: days });
			this.session.toast(days === null ? "Closed projects are kept until deleted" : `Closed projects are deleted ${days === 1 ? "1 day" : `${days} days`} after closing`);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.savingRetention = false;
		}
	}

	/** "deleted in 2 days", "deleted within the hour", or null when closed projects are kept. */
	deletesIn(container: ContainerDto, now = Date.now()): string | null {
		const days = this.retentionDays;
		if (days === null || !container.closedAt) return null;
		const left = Date.parse(container.closedAt) + days * DAY - now;
		if (left < 3600_000) return "deleted within the hour";
		if (left < DAY) return `deleted in ${Math.ceil(left / 3600_000)}h`;
		const whole = Math.round(left / DAY);
		return `deleted in ${whole === 1 ? "1 day" : `${whole} days`}`;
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
