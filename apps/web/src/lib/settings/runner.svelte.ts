import type { SelectOption } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { RunnersState, runnerSpec, type Runner } from "#lib/state/runners.svelte.ts";
import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";

const KIND = { official: "Official", "official-pro": "Official Pro", org: "Organization", personal: "Personal" } as const;

/** `northport-gpu-01 (Official, RTX 4090)`: a runner's name, then what else is worth knowing, in brackets. */
const optionLabel = (name: string, details: (string | null | undefined | false)[]): string => {
	const rest = details.filter(Boolean);
	return rest.length ? `${name} (${rest.join(", ")})` : name;
};

/** The Runner tab: where the workspace runs, what that machine is, and moving it to another one. */
export class RunnerSettings {
	readonly runners: RunnersState;
	/** Runner picked in the select, waiting for the move to be confirmed. */
	moveTo = $state<string | null>(null);
	moving = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly session: WorkspaceSession) {
		this.runners = new RunnersState(() => session.workspace?.orgId);
		void this.runners.load();
	}

	get #workspace(): WorkspaceDto {
		return this.session.workspace!;
	}

	/** The workspace's runner as the organization lists it (version, machine); null until the list is read, or for someone who may not read it. */
	get current(): Runner | null {
		const id = this.#workspace.runner?.id;
		return this.runners.runners.find((runner) => runner.id === id) ?? null;
	}

	get kind(): string {
		const runner = this.#workspace.runner;
		return runner ? KIND[runner.kind] : "";
	}

	/** `Linux · 32 CPU · 128 GB · RTX 4090`: the machine, without the version (the card shows that on its own). */
	get spec(): string {
		return this.current ? runnerSpec({ ...this.current, version: null }) : "";
	}

	/** The machine works without containers (a runner in direct mode): nothing can be measured or capped per container. */
	get direct(): boolean {
		return this.current?.capabilities?.driver === "process";
	}

	/** The online runners this workspace may move to. */
	get #movable(): Runner[] {
		return this.runners.online.filter((runner) => runner.kind !== "personal" || runner.mine);
	}

	get options(): SelectOption[] {
		const options = this.#movable.map((runner) => {
			const gpu = runner.capabilities?.gpu[0]?.replace(/^NVIDIA\s+(GeForce\s+)?/i, "");
			return { value: runner.id, label: optionLabel(runner.name, [KIND[runner.kind], gpu, runner.capabilities?.sandboxedDocker && "Docker"]) };
		});
		// The current runner stays in the list even when it is offline (or the list has not loaded).
		const current = this.#workspace.runner;
		if (current && !options.some((option) => option.value === current.id)) options.unshift({ value: current.id, label: optionLabel(current.name, [KIND[current.kind], !current.online && "offline"]) });
		return options;
	}

	/** Other runners the workspace could move to that can give its containers Docker (they have Sysbox). */
	get dockerElsewhere(): Runner[] {
		const id = this.#workspace.runner?.id;
		return this.#movable.filter((runner) => runner.id !== id && runner.capabilities?.sandboxedDocker);
	}

	/** Why "Docker inside containers" cannot be turned on here, and what would make it possible; null when it can. */
	get dockerMissing(): string | null {
		const runner = this.#workspace.runner;
		if (runner?.sandboxedDocker) return null;
		if (this.direct) return "This runner runs workspaces without containers (direct mode), so there is no Docker inside containers on it.";
		const elsewhere = this.dockerElsewhere.map((r) => r.name);
		const move = elsewhere.length ? ` Or move the workspace to a runner that has it, above: ${elsewhere.join(", ")}.` : " None of the runners this workspace can move to has it yet.";
		return `${runner?.name ?? "This runner"} cannot run Docker inside containers: its Docker has no Sysbox runtime. Install Sysbox on that machine and restart the runner (with Docker Compose: docker compose up -d again), and the switch appears here.${move}`;
	}

	/** Why "Android emulator (KVM)" cannot be turned on here, and where it could; null when it can. */
	get kvmMissing(): string | null {
		const runner = this.#workspace.runner;
		if (runner?.kvm) return null;
		if (this.direct) return "This runner runs workspaces without containers (direct mode), so containers get no /dev/kvm from it.";
		const elsewhere = this.#movable.filter((r) => r.id !== runner?.id && r.capabilities?.kvm).map((r) => r.name);
		const move = elsewhere.length ? ` Move the workspace to a runner that has it, above: ${elsewhere.join(", ")}.` : " Move the workspace to a runner that has it; none of the runners it can move to has it yet.";
		return `${runner?.name ?? "This runner"}'s machine has no /dev/kvm (a cloud VM without nested virtualisation, or a Mac or Windows Docker host), so no Android emulator can run in its containers.${move}`;
	}

	get target(): Runner | null {
		return this.runners.runners.find((runner) => runner.id === this.moveTo) ?? null;
	}

	/** With its runner down, the only other copy of a workspace is the one in the organization's bucket. */
	get down(): boolean {
		return !!this.#workspace.runner && !this.#workspace.runner.online;
	}

	/** Down, and nothing in storage to restore from: it cannot go anywhere until the runner is back. */
	get stuck(): boolean {
		return this.down && (!this.#workspace.storageConnected || !this.#workspace.lastSyncedAt);
	}

	get note(): string {
		const workspace = this.#workspace;
		if (!this.down) return "Moving copies the workspace's files straight to the new runner. It stays where it is until the copy is complete; containers then restart.";
		if (!workspace.storageConnected) return "This runner is offline and the organization has no storage bucket, so the only copy of this workspace is on that runner. It cannot be moved, and its images and files cannot be shown, until the runner is back. Connecting storage (in Settings, under Storage) keeps a copy for next time.";
		if (!workspace.lastSyncedAt) return "This runner is offline and nothing of this workspace has reached storage yet, so it cannot be moved until the runner is back.";
		return `This runner is offline. Moving now restores the copy that reached storage ${relativeTime(workspace.lastSyncedAt)}: anything changed after that, and commits that were not pushed, stay on the old runner.`;
	}

	get confirmBody(): string {
		return this.down
			? `The current runner is offline, so the workspace is restored on the new runner from the copy that reached storage ${relativeTime(this.#workspace.lastSyncedAt)}. Changes after that and commits that were not pushed are not in it. Repositories are cloned again and project worktrees come back from their pushed branches.`
			: "The workspace's files, repositories and project worktrees are copied straight from its current runner to the new one. Nobody can edit while that runs. If the copy fails, the workspace stays where it is.";
	}

	/** Moves the workspace to the picked runner. Resolves to the workspace, or null with `error` set. */
	async move(): Promise<WorkspaceDto | null> {
		if (!this.moveTo) return null;
		this.moving = true;
		this.error = null;
		try {
			const moved = await this.session.update({ runnerId: this.moveTo });
			this.session.toast(`Moving to ${moved.runner?.name ?? "the new runner"}…`);
			return moved;
		} catch (err) {
			// `runner_offline` and `storage_required` come with a sentence that says what to do.
			this.error = errorText(err);
			return null;
		} finally {
			this.moving = false;
			this.moveTo = null;
		}
	}
}
