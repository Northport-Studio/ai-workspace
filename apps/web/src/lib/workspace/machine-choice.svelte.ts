import { WorkspaceRunnersState, type WorkspaceRunners } from "#lib/runners/workspace-runners.svelte.ts";

/** "The workspace's machine": the default, where a project's commands run unless another machine is picked. */
export const HOME_MACHINE = "The workspace's machine";

export interface MachineOption {
	/** Null: the workspace's own machine. */
	id: string | null;
	name: string;
	online: boolean;
}

/**
 * The machines a project made here can run on: the workspace's own first, then the ones the workspace added for all its
 * projects (Workspace settings → Runners). A machine added for one project only is that project's, not offered here.
 */
export function machinesOf(data: WorkspaceRunners | null): MachineOption[] {
	const home: MachineOption = { id: null, name: HOME_MACHINE, online: data?.home?.online ?? true };
	if (!data) return [home];
	const seen = new Set<string>(data.home ? [data.home.id] : []);
	const others = data.allowed.flatMap((allowance) => {
		if (allowance.containerId || seen.has(allowance.runner.id)) return [];
		seen.add(allowance.runner.id);
		return [{ id: allowance.runner.id, name: allowance.runner.name, online: allowance.runner.online }];
	});
	return [home, ...others];
}

/**
 * "Runs on", beside who works, in the start box and the workspace chat: which of the workspace's machines a project
 * runs its builds, tests and other commands on (`runnerId` on the project; its agent stays on the workspace machine
 * and runs them there with `yard remote run`). The machines load when the menu first opens.
 */
export class MachineChoice {
	/** Null: the workspace's own machine. */
	runnerId = $state<string | null>(null);
	/** The menu hangs from this while it is open. */
	anchor = $state<HTMLElement | null>(null);
	readonly runners: WorkspaceRunnersState;

	constructor(workspaceId: () => string | null | undefined) {
		this.runners = new WorkspaceRunnersState(workspaceId);
	}

	get options(): MachineOption[] {
		return machinesOf(this.runners.data);
	}

	get label(): string {
		if (!this.runnerId) return HOME_MACHINE;
		return this.options.find((option) => option.id === this.runnerId)?.name ?? "Another machine";
	}

	/** What the project is made with: nothing for the workspace's machine. */
	get body(): { runnerId?: string } {
		return this.runnerId ? { runnerId: this.runnerId } : {};
	}

	toggle(anchor: HTMLElement): void {
		this.anchor = this.anchor ? null : anchor;
		if (this.anchor && !this.runners.data) void this.runners.load();
	}

	pick(id: string | null): void {
		this.runnerId = id;
		this.anchor = null;
		if (id && !this.runners.data) void this.runners.load();
	}
}
