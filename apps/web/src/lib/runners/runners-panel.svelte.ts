/**
 * The Runners panel (docs/design/screens.md → Runners): the one place runners are managed, opened from the Runners
 * pill on every page (`?runners`). What the Runners page did, over the page that is open: this workspace's runners
 * (its home and the ones it allows), the organization's, the person's own and the official ones, each row opening its
 * settings; updates and restarts; vault approvals (`?approve=<runner>`) and machine changes under their runner's row.
 */
import { belowMinimum } from "@yard/shared";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { controlLabel, PAUSED_NOTICE, runnerSpec, runnerUpdateNotice } from "#lib/format/runners.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { type Runner, runnerComposeNotice, type RunnersState } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { VaultState } from "#lib/state/vault.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { setupAgain } from "./register-steps.ts";
import { APPROVE_PARAM, connectUrl, runnerSettingsUrl, runnersPanelUrl } from "./settings-param.ts";
import { cancelRunnerUpdate, restartRunner, updateRunner } from "./update.ts";
import { WorkspaceRunnersState } from "./workspace-runners.svelte.ts";


export class RunnersPanelState {
	readonly vault: VaultState;
	readonly workspace: WorkspaceRunnersState;
	/** The approval card a link pointed at (`?approve=<runner>`): outlined until it is approved. */
	highlighted = $state<string | null>(null);
	/** Why that link has nothing to approve here. */
	approveNotice = $state<string | null>(null);
	/** Which device decision is in flight, as `<runner id>:<action>`. */
	deviceBusy = $state<string | null>(null);
	/** "seen 2m ago" moves on by itself. */
	now = $state(Date.now());
	/** The `?approve=` link already answered, and whether the list was read again for it. */
	#approveHandled: string | null = null;
	#approveReloaded = false;
	#approveReload: Promise<void> | null = null;

	constructor(
		readonly runners: RunnersState,
		private readonly input: () => { orgId: string | undefined; orgSlug: string; admin: boolean; workspaceId: string | null },
	) {
		this.vault = new VaultState(() => input().orgId);
		this.workspace = new WorkspaceRunnersState(() => input().workspaceId);
	}

	get admin(): boolean {
		return this.input().admin;
	}

	get workspaceId(): string | null {
		return this.input().workspaceId;
	}

	/** An organization's admins manage its runners; a person manages their own personal ones. */
	manages(runner: Runner): boolean {
		return (runner.kind === "org" && this.admin) || (runner.kind === "personal" && !!runner.mine);
	}

	get orgRunners(): Runner[] {
		return this.runners.runners.filter((r) => r.kind === "org");
	}
	get personalRunners(): Runner[] {
		return this.runners.runners.filter((r) => r.kind === "personal");
	}
	get officialRunners(): Runner[] {
		return this.runners.runners.filter((r) => r.kind === "official" || r.kind === "official-pro");
	}
	/** The first official runner: where a new workspace goes unless the person picks another. */
	get defaultId(): string | null {
		return this.officialRunners.find((r) => r.online && r.hosting.acceptsWorkspaces)?.id ?? null;
	}

	get description(): string {
		return "The machines your workspaces run on. Official computers are run by Yard; your own machines connect with the Yard app or the yard command.";
	}

	settingsHref(runner: Runner | { id: string }): string {
		return runnerSettingsUrl(page.url.href, runner.id);
	}

	get connectHref(): string {
		return connectUrl(runnersPanelUrl(page.url.href, false), true, this.workspaceId);
	}

	get manageWorkspaceHref(): string {
		const url = new URL(runnersPanelUrl(page.url.href, false), "http://local");
		url.searchParams.set("settings", "runner");
		return `${url.pathname}${url.search}`;
	}

	/** What the row says under its spec: an update, a paused runner, a set-up-again notice. */
	notice(runner: Runner): string | undefined {
		if (runner.online && runner.capabilities?.control?.paused) return PAUSED_NOTICE;
		if (!this.manages(runner)) return undefined;
		const again = setupAgain(runner, this.vault.statusOf(runner.id));
		return runnerUpdateNotice(runner, this.runners.releases?.latest?.version, this.runners.updating[runner.id]?.to) ?? runnerComposeNotice(runner, this.runners.releases?.composeVersion) ?? again?.notice ?? undefined;
	}

	again(runner: Runner) {
		return this.manages(runner) ? setupAgain(runner, this.vault.statusOf(runner.id)) : null;
	}

	spec(runner: Runner): string {
		return [runnerSpec(runner), controlLabel(runner.capabilities?.control)].filter(Boolean).join(" · ");
	}

	warning(runner: Runner): string | undefined {
		return runner.online && runner.capabilities ? (belowMinimum(runner.capabilities) ?? undefined) : undefined;
	}

	/** "2m ago" for a time the panel shows. */
	since(iso: string | null | undefined): string {
		return relativeTime(iso, this.now);
	}

	lastSeen(runner: Runner): string | undefined {
		return runner.online ? undefined : relativeTime(runner.lastSeenAt, this.now) || undefined;
	}

	canUpdate(runner: Runner): boolean {
		return this.manages(runner) && runner.online && !this.runners.updating[runner.id] && !runner.updatePending && !!runnerUpdateNotice(runner, this.runners.releases?.latest?.version);
	}

	update(runner: Runner): Promise<void> {
		return updateRunner(this.runners, runner);
	}
	cancelUpdate(runner: Runner): Promise<void> {
		return cancelRunnerUpdate(this.runners, runner);
	}
	restart(runner: Runner): Promise<void> {
		return restartRunner(this.runners, runner);
	}

	get vaultSettingsHref(): string {
		return orgSettingsUrl(page.url.href, "vault");
	}

	async approveVault(runner: Runner): Promise<void> {
		if (await this.vault.approve(runner.id)) toasts.show(`${runner.name} can open this organization's secrets`);
		else toasts.show(this.vault.error ?? "Could not approve vault access", "error");
	}

	async decideDevice(runner: Runner, action: "approve" | "reject" | "reset"): Promise<void> {
		this.deviceBusy = `${runner.id}:${action}`;
		const ok = await this.runners.decideDevice(runner.id, action);
		this.deviceBusy = null;
		if (!ok) {
			toasts.show(this.runners.error ?? "Could not change the computer's machine", "error");
			return;
		}
		toasts.show(action === "approve" ? `${runner.name} is pinned to its new machine` : action === "reject" ? `Refused the other machine. Rotate ${runner.name}'s token if it may have leaked.` : `${runner.name} will be pinned to the next machine it connects from`);
	}

	/** Shows a runner that did not come back on its new build, once. */
	showStuck(): void {
		if (!this.runners.stuck) return;
		toasts.show(this.runners.stuck, "error");
		this.runners.stuck = null;
	}

	/**
	 * `?approve=<runner>` (the chat's "Approve vault access" after a turn failed with vault_missing): once the runners
	 * and the vault are read, outline that runner's approval card, or say why there is none; the address is clean again.
	 */
	handleApprove(): void {
		const wanted = page.url.searchParams.get(APPROVE_PARAM);
		if (!wanted || wanted === this.#approveHandled || !this.runners.loaded || (this.admin && !this.vault.data && !this.vault.error)) return;
		const runner = this.runners.runners.find((r) => r.id === wanted);
		// A list read before the runner existed (or not read yet): read it once more, and decide once that is back,
		// before saying it is not one of the organization's.
		if (!runner) {
			if (!this.#approveReload) {
				this.#approveReload = this.runners.load().finally(() => {
					this.#approveReloaded = true;
					this.handleApprove();
				});
				return;
			}
			if (!this.#approveReloaded) return;
		}
		// Once per link: the address is cleaned up below, but effects may run again before it is.
		this.#approveHandled = wanted;
		const status = this.vault.statusOf(wanted);

		this.highlighted = null;
		this.approveNotice = null;
		if (!this.admin) this.approveNotice = "Only an org admin can approve vault access. Send this page's link to one of your organization's admins.";
		else if (this.vault.candidate(wanted)) this.highlighted = wanted;
		else if (status === "holder" || status === "unloaded" || status === "waiting") toasts.show(`${runner?.name ?? "That computer"} already has vault access. Retry the message in the chat.`);
		else this.approveNotice = runner ? `${runner.name} is not waiting for vault access approval.` : "That computer is not one of this organization's computers.";
		const url = new URL(page.url.href);
		url.searchParams.delete(APPROVE_PARAM);
		void goto(`${url.pathname}${url.search}${url.hash}`, { replace: true, reset: false });
	}
}
