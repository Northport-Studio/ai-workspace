import type { ActionSettings } from "@yard/shared/contract";
import type { SelectOption } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
import type { RunnerSettings } from "./runner.svelte.ts";

/** How long run files and logs are kept. */
export const KEEP_CHOICES: SelectOption[] = [7, 30, 90, 365].map((days) => ({ value: String(days), label: `${days} days` }));
/** How many runs at the same time: 1 to 10 (the API takes up to 20). */
export const PARALLEL_CHOICES: SelectOption[] = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
export const INBOUND_CHOICES: SelectOption[] = [
	{ value: "apply_after_review", label: "Apply after review" },
	{ value: "apply", label: "Apply" },
	{ value: "ignore", label: "Ignore" },
];

/**
 * Workspace settings › Actions: git versioning, where and how many runs, and what agents may do. Each change is saved at
 * once (PUT); only owners may change them, everyone else reads them.
 */
export class ActionsSettingsState {
	value = $state.raw<ActionSettings | null>(null);
	error = $state<string | null>(null);
	saving = $state(false);
	/** The workspace's members, for who is told when a run waits; null until read (or when they cannot be). */
	members = $state.raw<{ id: string; name: string }[] | null>(null);
	/** What the remote and branch fields hold while typed, saved on leaving the field. */
	remote = $state("");
	branch = $state("");

	constructor(
		private readonly session: ProjectContext,
		private readonly runner: RunnerSettings,
	) {}

	get #projectId(): string {
		return this.session.project!.id;
	}

	get canEdit(): boolean {
		return this.session.isOwner;
	}

	/** The runners runs may start on: the workspace's own first ("Workspace default"), then the organization's. */
	get runnerOptions(): SelectOption[] {
		const own = this.session.project?.runner?.name;
		return [{ value: "", label: own ? `Workspace default (${own})` : "Workspace default" }, ...this.runner.runners.runners.map((runner) => ({ value: runner.id, label: runner.name }))];
	}

	async load(): Promise<void> {
		try {
			const value = await unwrap(api.GET("/v1/workspaces/{ws}/action-settings", { params: { path: { ws: this.#projectId } } }));
			this.value = value;
			this.remote = value.remoteRepo ?? "";
			this.branch = value.branch;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
		try {
			const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: this.#projectId } } }));
			this.members = share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
		} catch {
			this.members = null;
		}
	}

	/** Saves one change; the switch or select goes back when it is refused. */
	async change(patch: Partial<ActionSettings>): Promise<void> {
		const before = this.value;
		if (!before || !this.canEdit) return;
		this.value = { ...before, ...patch };
		this.saving = true;
		try {
			this.value = await unwrap(api.PUT("/v1/workspaces/{ws}/action-settings", { params: { path: { ws: this.#projectId } }, body: patch }));
			this.error = null;
		} catch (err) {
			this.value = before;
			this.error = errorText(err);
		} finally {
			this.saving = false;
		}
	}

	saveRemote(): void {
		const remote = this.remote.trim() || null;
		if (remote !== (this.value?.remoteRepo ?? null)) void this.change({ remoteRepo: remote });
	}

	saveBranch(): void {
		const branch = this.branch.trim();
		if (branch && branch !== this.value?.branch) void this.change({ branch });
		else this.branch = this.value?.branch ?? "";
	}

	toggleNotify(userId: string, on: boolean): void {
		const ids = this.value?.notifyUserIds ?? [];
		void this.change({ notifyUserIds: on ? [...new Set([...ids, userId])] : ids.filter((id) => id !== userId) });
	}
}
