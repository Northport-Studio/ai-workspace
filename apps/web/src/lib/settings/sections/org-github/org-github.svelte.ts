/**
 * GitHub, "For everyone" (O12): the Yard app's installations for this org. Who pushes as whom is said once, in the
 * person's own part (`../github-accounts`).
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
