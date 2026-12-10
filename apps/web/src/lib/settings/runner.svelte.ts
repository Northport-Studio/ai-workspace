import { runnerKindLabel, type RunnerChoice } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { platformSpec, runnerChoice } from "#lib/format/runners.ts";
import { WorkspaceRunnersState } from "#lib/runners/workspace-runners.svelte.ts";
import { RunnersState, runnerSpec, type Runner } from "#lib/state/runners.svelte.ts";
import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";


/** The Runner tab: where the workspace runs, what that machine is, and moving it to another one. */
export class RunnerSettings {
	readonly runners: RunnersState;
	/** Runners the workspace allows besides its home runner, for its agents' remote runs. */
	readonly allowed: WorkspaceRunnersState;
	/** The runner picked in "Allow a runner", waiting for Allow. */
	allowPick = $state<string | null>(null);
	allowOpen = $state(false);
	/** Runner picked in the select, waiting for the move to be confirmed. */
	moveTo = $state<string | null>(null);
	moving = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly session: WorkspaceSession) {
		this.runners = new RunnersState(() => session.workspace?.orgId);
		void this.runners.load();
		this.allowed = new WorkspaceRunnersState(() => session.workspace?.id);
		void this.allowed.load();
	}

	/** Runners the viewer could allow here, in the one runner picker. */
	get allowChoices(): RunnerChoice[] {
		return (this.allowed.data?.candidates ?? []).map((r) => ({ id: r.id, name: r.name, kind: r.kind, spec: platformSpec(r), online: r.online, disabled: r.outdated ? "Too old for remote runs: update it" : undefined }));
	}

	async allowPicked(): Promise<void> {
		if (!this.allowPick) return;
		if (await this.allowed.allow(this.allowPick)) {
			this.allowPick = null;
			this.allowOpen = false;
		}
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
		return runner ? runnerKindLabel(runner.kind) : "";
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

	/** The runners it could move to, in the one runner picker; the current one is shown as "home". */
	get choices(): RunnerChoice[] {
		const id = this.#workspace.runner?.id;
		return this.#movable.map((runner) => runnerChoice(runner, runner.id === id ? null : undefined, runner.id === id ? "home" : undefined));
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
		if (this.direct) return "This computer runs workspaces without containers (direct mode), so there is no Docker inside containers on it.";
		const elsewhere = this.dockerElsewhere.map((r) => r.name);
		const move = elsewhere.length ? ` Or move the workspace to a computer that has it, above: ${elsewhere.join(", ")}.` : " None of the computers this workspace can move to has it yet.";
		return `${runner?.name ?? "This computer"} cannot run Docker inside containers: its Docker has no Sysbox runtime. Install Sysbox on that machine and restart Yard there (with Docker Compose: docker compose up -d again), and the switch appears here.${move}`;
	}

	/** Why "Android emulator (KVM)" cannot be turned on here, and where it could; null when it can. */
	get kvmMissing(): string | null {
		const runner = this.#workspace.runner;
		if (runner?.kvm) return null;
		if (this.direct) return "This computer runs workspaces without containers (direct mode), so containers get no /dev/kvm from it.";
		const elsewhere = this.#movable.filter((r) => r.id !== runner?.id && r.capabilities?.kvm).map((r) => r.name);
		const move = elsewhere.length ? ` Move the workspace to a computer that has it, above: ${elsewhere.join(", ")}.` : " Move the workspace to a computer that has it; none of the computers it can move to has it yet.";
		return `${runner?.name ?? "This computer"}'s machine has no /dev/kvm (a cloud VM without nested virtualisation, or a Mac or Windows Docker host), so no Android emulator can run in its containers.${move}`;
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
		if (!this.down) return "Moving copies the workspace's files straight to the new computer. It stays where it is until the copy is complete; containers then restart.";
		if (!workspace.storageConnected) return "This computer is offline and the organization has no storage bucket, so the only copy of this workspace is on that computer. It cannot be moved, and its images and files cannot be shown, until the computer is back. Connecting storage (in Settings, under Storage) keeps a copy for next time.";
		if (!workspace.lastSyncedAt) return "This computer is offline and nothing of this workspace has reached storage yet, so it cannot be moved until the computer is back.";
		return `This computer is offline. Moving now restores the copy that reached storage ${relativeTime(workspace.lastSyncedAt)}: anything changed after that, and commits that were not pushed, stay on the old computer.`;
	}

	get confirmBody(): string {
		return this.down
			? `The current computer is offline, so the workspace is restored on the new computer from the copy that reached storage ${relativeTime(this.#workspace.lastSyncedAt)}. Changes after that and commits that were not pushed are not in it. Repositories are cloned again and project worktrees come back from their pushed branches.`
			: "The workspace's files, repositories and project worktrees are copied straight from its current computer to the new one. Nobody can edit while that runs. If the copy fails, the workspace stays where it is.";
	}

	/** Moves the workspace to the picked runner. Resolves to the workspace, or null with `error` set. */
	async move(): Promise<WorkspaceDto | null> {
		if (!this.moveTo) return null;
		this.moving = true;
		this.error = null;
		try {
			const moved = await this.session.update({ runnerId: this.moveTo });
			this.session.toast(`Moving to ${moved.runner?.name ?? "the new computer"}…`);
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
