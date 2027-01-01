/**
 * Org → GitHub app (O12): the Yard app's installations for this org, and who pushes as whom.
 * Pushes no project names an account for go out as the person's default GitHub account; with none, as this app.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { githubResultText } from "#lib/format/github.ts";
import { type GithubInstallation, GithubState } from "#lib/state/github.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { pendingSetup } from "#lib/state/setup.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export const ACCOUNT_TYPE: Record<string, string> = { Organization: "Organization", User: "Personal account" };

export class OrgGithubSystem {
	readonly github: GithubState;
	removing = $state<GithubInstallation | null>(null);

	constructor(readonly orgState: OrgState) {
		this.github = new GithubState(() => orgState.org?.id);
	}

	get isAdmin(): boolean {
		return this.orgState.isAdmin;
	}

	/** Who your pushes go out as here, in words. */
	get pushNote(): string {
		const me = this.github.me;
		if (me?.connected && me.login) return `Your pushes go out as @${me.login}, your default GitHub account, unless a project picks another.`;
		return this.github.installations.length ? "You have no GitHub account linked: your pushes go out as this organization's Yard app." : "Link a GitHub account, or install the Yard app, so agents can push.";
	}

	mount = () => {
		void this.github.load();
		// GitHub sends the browser back here with `?github=installed|requested|taken|failed`.
		const result = page.url.searchParams.get("github");
		if (!result) return;
		if (pendingSetup()?.org === page.params.org) return void goto(`/setup?github=${encodeURIComponent(result)}`, { replaceState: true });
		const message = githubResultText(result);
		if (message) toasts.show(message.text, message.tone);
		const url = new URL(page.url.href);
		url.searchParams.delete("github");
		void goto(`${url.pathname}${url.search}${url.hash}`, { replaceState: true });
	};

	install = async () => {
		if (!(await this.github.install(`${page.url.pathname}${page.url.search}`))) toasts.show(this.github.error ?? "Could not reach GitHub", "error");
	};

	confirmRemove = async () => {
		const installation = this.removing;
		if (!installation) return;
		if (await this.github.removeInstallation(installation.id)) {
			this.removing = null;
			toasts.show(`Removed the installation on ${installation.accountLogin}`);
		} else toasts.show(this.github.error ?? "Could not remove the installation", "error");
	};
}

export const create = (ctx: SectionContext) => new OrgGithubSystem(ctx.orgState);
