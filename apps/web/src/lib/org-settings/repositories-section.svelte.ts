import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { OrgAppsState } from "#lib/apps/org-apps.svelte.ts";
import { githubResultText } from "#lib/format/github.ts";
import { type GithubInstallation, GithubState } from "#lib/state/github.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { type Repo, ReposState } from "#lib/state/repos.svelte.ts";
import { pendingSetup } from "#lib/state/setup.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { orgSettingsUrl } from "./tabs.ts";

/** Organization settings, Repositories: the GitHub App, your connection and the repositories. Create while the section starts. */
export class RepositoriesSectionView {
	readonly github: GithubState;
	readonly repos: ReposState;
	readonly orgApps: OrgAppsState;

	removingInstallation = $state<GithubInstallation | null>(null);
	disconnecting = $state<Repo | null>(null);

	// GitHub sends the browser back to the page this dialog is open over; an address too long for it, to the section's own.
	back = $derived.by(() => {
		const here = orgSettingsUrl(page.url.href, "repositories");
		return here.length <= 300 ? here : `/${this.orgState().org?.slug ?? ""}/settings/repositories`;
	});

	constructor(private readonly orgState: () => OrgState) {
		const orgId = () => orgState().org?.id;
		const github = (this.github = new GithubState(orgId));
		const repos = (this.repos = new ReposState(orgId));
		const orgApps = (this.orgApps = new OrgAppsState(orgId));

		// The org default apps of each connected repository, once the list is known.
		const repoSlugs = $derived(repos.loaded ? repos.repos.map((repo) => repo.slug) : []);
		$effect(() => {
			const slugs = repoSlugs;
			if (slugs.length) untrack(() => void orgApps.load(slugs));
		});

		$effect(() => {
			if (!orgId()) return;
			// Only the org decides when to load; what the loaders read is not a dependency.
			untrack(() => {
				void github.load();
				void repos.load();
			});
			return () => repos.dispose();
		});

		// GitHub's redirects land here with `?github=…`: say what happened once, then drop the query.
		$effect(() => {
			const result = page.url.searchParams.get("github");
			if (!result) return;
			// Only the result goes: the address still says which page is open and that this dialog is.
			const url = new URL(page.url.href);
			url.searchParams.delete("github");
			const path = `${url.pathname}${url.search}${url.hash}`;
			const slug = page.params.org;
			untrack(() => {
				// The setup wizard sent the browser to install the App: hand the result back to it.
				if (pendingSetup()?.org === slug) {
					void goto(`/setup?github=${encodeURIComponent(result)}`, { replaceState: true });
					return;
				}
				const message = githubResultText(result);
				if (message) toasts.show(message.text, message.tone);
				void goto(path, { replaceState: true, reset: false });
			});
		});

		// What can be added depends on who is connected: read it once that is known, and again when it changes.
		$effect(() => {
			const me = github.me;
			if (!me) return;
			// A connection whose token cannot be read any more lists nothing either: it is renewed first.
			untrack(() => (me.connected && me.usable !== false ? void repos.loadAvailable() : repos.markUnconnected()));
		});
	}

	install = async () => {
		if (!(await this.github.install())) toasts.show(this.github.error ?? "Could not reach GitHub", "error");
	};

	confirmRemoveInstallation = async () => {
		const installation = this.removingInstallation;
		if (!installation) return;
		if (await this.github.removeInstallation(installation.id)) {
			this.removingInstallation = null;
			toasts.show(`Removed the installation on ${installation.accountLogin}`);
			if (this.github.usable) void this.repos.loadAvailable();
		} else toasts.show(this.github.error ?? "Could not remove the installation", "error");
	};

	reconnect = async () => {
		if (!(await this.github.connect(this.back))) toasts.show(this.github.error ?? "Could not reach GitHub", "error");
	};

	setPullsTo = async (repo: Repo, parent: boolean) => {
		if (await this.repos.setPullsTo(repo.id, parent)) toasts.show(parent ? `Pull requests from ${repo.fullName} now open on ${repo.parent}` : `Pull requests from ${repo.fullName} now stay on it`);
		else toasts.show(this.repos.error ?? "Could not change where pull requests open", "error");
	};

	confirmDisconnect = async () => {
		const repo = this.disconnecting;
		if (!repo) return;
		if (await this.repos.disconnect(repo.id)) {
			this.disconnecting = null;
			toasts.show(`Disconnected ${repo.fullName}`);
		} else {
			// Most often: a workspace still mounts it. The API says so in plain words.
			this.disconnecting = null;
			toasts.show(this.repos.error ?? "Could not disconnect the repository", "error");
		}
	};
}
