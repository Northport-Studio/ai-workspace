/**
 * The dialogs that open over any page of an org by a query parameter (plan F37): a runner's settings (`?runner=`), the
 * Runners panel (`?runners`), Connect a machine (`?connect`), the org's settings (`?org-settings=`) and the account's
 * (`?account=`). This reads the address, keeps what each dialog is drawn with, and loads what an open one needs;
 * `DialogRoute.svelte` draws them. Made by the org layout, for the old chrome and the shell alike.
 */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { closeAccount, openAccount, ACCOUNT_PARAM, parseAccountTab } from "#lib/account/tabs.ts";
import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
import { closeOrgSettings, openOrgSettings, ORG_SETTINGS_PARAM, parseOrgSection } from "#lib/org-settings/tabs.ts";
import { ConnectMachineState } from "#lib/runners/connect-machine.svelte.ts";
import { RunnersPanelState } from "#lib/runners/runners-panel.svelte.ts";
import { CONNECT_PARAM, connectUrl, parseRunnerTab, RUNNER_PARAM, RUNNER_TAB_PARAM, RUNNERS_PARAM, runnerSettingsUrl, runnersPanelUrl, type RunnerTab } from "#lib/runners/settings-param.ts";
import { OrgUsageState } from "#lib/settings/org-usage.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import type { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";

type AccountTab = NonNullable<ReturnType<typeof parseAccountTab>>;
type OrgSection = string;

export interface DialogRouteDeps {
	url: () => Pick<URL, "href" | "pathname" | "search"> & { searchParams: Pick<URLSearchParams, "get" | "has"> };
	org: OrgState;
	nav: WorkspaceNav;
	slug: () => string;
	admin: () => boolean;
	/** The workspace open now (its slug), for the Runners panel's "this workspace". */
	workspaceSlug: () => string | null;
}

export class DialogRouteState {
	readonly #d: DialogRouteDeps;
	readonly runnersPanel: RunnersPanelState;

	readonly runnersOpen = $derived.by(() => this.#d.url().searchParams.has(RUNNERS_PARAM));
	readonly connectOpen = $derived.by(() => this.#d.url().searchParams.has(CONNECT_PARAM));
	readonly connectWorkspace = $derived.by(() => this.#d.url().searchParams.get(CONNECT_PARAM) || null);
	readonly orgSection: OrgSection | null = $derived.by(() => parseOrgSection(this.#d.url().searchParams.get(ORG_SETTINGS_PARAM)));
	readonly accountTab: AccountTab | null = $derived.by(() => parseAccountTab(this.#d.url().searchParams.get(ACCOUNT_PARAM)));
	readonly runnerId = $derived.by(() => this.#d.url().searchParams.get(RUNNER_PARAM));
	readonly runnerTab: RunnerTab = $derived.by(() => parseRunnerTab(this.#d.url().searchParams.get(RUNNER_TAB_PARAM)));

	readonly settingsRunner = $derived.by(() => (this.runnerId ? (this.#d.nav.runners.runners.find((r) => r.id === this.runnerId) ?? null) : null));
	readonly panelWorkspaceId = $derived.by(() => {
		const slug = this.#d.workspaceSlug();
		return slug ? (this.#d.nav.workspaces.workspaces.find((w) => w.slug === slug)?.id ?? null) : null;
	});

	/** The Connect a machine dialog's steps: new each time it opens, for the workspace named when it opened. */
	readonly connectMachine = $derived.by(() => (this.connectOpen && this.#d.org.org ? untrack(() => new ConnectMachineState(() => this.#d.nav.runners.releases, this.connectWorkspace)) : null));
	/** The Integrations and Usage sections' models: one each time the section is opened. */
	readonly orgIntegrations = $derived.by(() =>
		this.orgSection === "integrations" && this.#d.org.org ? untrack(() => new IntegrationsState(() => ({ kind: "org", orgId: this.#d.org.org?.id ?? "", canEdit: this.#d.org.isAdmin }))) : null,
	);
	readonly orgUsage = $derived.by(() => (this.orgSection === "usage" && this.#d.org.org ? untrack(() => new OrgUsageState(() => this.#d.org.org?.id)) : null));

	constructor(deps: DialogRouteDeps) {
		this.#d = deps;
		this.runnersPanel = new RunnersPanelState(deps.nav.runners, () => ({ orgId: deps.org.org?.id, orgSlug: deps.slug(), admin: deps.admin(), workspaceId: this.panelWorkspaceId }));
	}

	/** An organization's admins manage its runners; a person manages their own personal ones. */
	managesRunner(runner: { kind: string; mine?: boolean }): boolean {
		return (runner.kind === "org" && this.#d.org.isAdmin) || (runner.kind === "personal" && !!runner.mine);
	}

	/** Loads what an open dialog needs while it is open. Call while the layout is set up. */
	mount(): void {
		const { org, nav } = this.#d;
		const panel = this.runnersPanel;
		$effect(() => {
			if (!this.runnersOpen || !org.org?.id) return;
			untrack(() => {
				void nav.runners.loadReleases();
				void panel.vault.load();
				if (!nav.workspaces.loaded) void nav.workspaces.load();
			});
			const timer = setInterval(() => (panel.now = Date.now()), 30_000);
			const stop = nav.runners.watch();
			return () => {
				clearInterval(timer);
				stop();
			};
		});
		$effect(() => {
			if (this.runnersOpen && this.panelWorkspaceId) untrack(() => void panel.workspace.load());
		});
		// A runner that connects may make the vault or receive its key: read it again then.
		const onlineKey = $derived(nav.runners.runners.map((r) => `${r.id}:${r.online}`).join(","));
		$effect(() => {
			void onlineKey;
			if (this.runnersOpen && org.org?.id) untrack(() => void panel.vault.load());
		});
		$effect(() => {
			void this.#d.url().search;
			void nav.runners.loaded;
			void nav.runners.runners;
			void panel.vault.data;
			if (this.runnersOpen) untrack(() => panel.handleApprove());
		});
		$effect(() => {
			if (nav.runners.stuck) untrack(() => panel.showStuck());
		});
		$effect(() => {
			if (this.connectOpen && org.org?.id) untrack(() => void nav.runners.loadReleases());
		});
		$effect(() => {
			// "New workspace" watches them too while it is open.
			if (this.runnerId && !nav.newOpen && org.org?.id) return nav.runners.watch();
		});
	}

	#replace(href: string): void {
		void goto(href, { replace: true, reset: false } as never);
	}

	runnerTabTo(tab: RunnerTab): void {
		if (this.settingsRunner) this.#replace(runnerSettingsUrl(this.#d.url().href, this.settingsRunner.id, tab));
	}

	closeRunner(): void {
		this.#replace(runnerSettingsUrl(this.#d.url().href, null));
	}

	closeRunners(): void {
		this.#replace(runnersPanelUrl(this.#d.url().href, false));
	}

	closeConnect(): void {
		this.#replace(connectUrl(this.#d.url().href, false));
	}

	connectHref(): string {
		return connectUrl(this.#d.url().href, true);
	}

	orgSectionTo = (section: OrgSection): void => void openOrgSettings(section);
	closeOrgSettings = (): void => void closeOrgSettings();
	accountTabTo = (tab: AccountTab): void => void openAccount(tab);
	closeAccount = (): void => void closeAccount();
}
