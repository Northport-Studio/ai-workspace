<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ConfirmDialog, EmptyState, Icon, Pill, RepoRow, SettingsHeading, SettingsPanel, Skeleton } from "@yard/shared/ui";
	import ConfigDialog from "#lib/apps/ConfigDialog.svelte";
	import { OrgAppsState } from "#lib/apps/org-apps.svelte.ts";
	import AddRepoPanel from "#lib/repos/AddRepoPanel.svelte";
	import { githubResultText, type GithubInstallation, GithubState } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type Repo, ReposState } from "#lib/state/repos.svelte.ts";
	import { pendingSetup } from "#lib/state/setup.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const github = new GithubState(() => orgState.org?.id);
	const repos = new ReposState(() => orgState.org?.id);
	const orgApps = new OrgAppsState(() => orgState.org?.id);

	// The org default apps of each connected repository, once the list is known.
	const repoSlugs = $derived(repos.loaded ? repos.repos.map((repo) => repo.slug) : []);
	$effect(() => {
		const slugs = repoSlugs;
		if (slugs.length) untrack(() => void orgApps.load(slugs));
	});

	$effect(() => {
		if (!orgState.org?.id) return;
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
		const path = page.url.pathname;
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

	let removingInstallation = $state<GithubInstallation | null>(null);
	let disconnecting = $state<Repo | null>(null);

	const ACCOUNT_TYPE: Record<string, string> = { Organization: "Organization", User: "Personal account" };

	async function install() {
		if (!(await github.install())) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function confirmRemoveInstallation() {
		const installation = removingInstallation;
		if (!installation) return;
		if (await github.removeInstallation(installation.id)) {
			removingInstallation = null;
			toasts.show(`Removed the installation on ${installation.accountLogin}`);
			if (github.usable) void repos.loadAvailable();
		} else toasts.show(github.error ?? "Could not remove the installation", "error");
	}

	async function reconnect() {
		if (!(await github.connect(`/${org?.slug ?? ""}/settings/repositories`))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function confirmDisconnect() {
		const repo = disconnecting;
		if (!repo) return;
		if (await repos.disconnect(repo.id)) {
			disconnecting = null;
			toasts.show(`Disconnected ${repo.fullName}`);
		} else {
			// Most often: a workspace still mounts it. The API says so in plain words.
			disconnecting = null;
			toasts.show(repos.error ?? "Could not disconnect the repository", "error");
		}
	}
</script>

<svelte:head><title>Repositories · Settings · {org?.name ?? "Yard"}</title></svelte:head>

{#snippet skeletonRows(count: number)}
	<SettingsPanel variant="list" aria-busy="true" aria-label="Loading">
		{#each { length: count }, i (i)}
			<div class={["flex flex-col gap-[8px] px-[2px] py-[12px]", i > 0 && "border-t border-line-dim"]}>
				<Skeleton width={i % 2 ? 150 : 190} />
				<Skeleton width={i % 2 ? 230 : 170} />
			</div>
		{/each}
	</SettingsPanel>
{/snippet}

{#if org}
	<div class="contents" data-page="settings-repositories">
		<SettingsHeading first title="GitHub App" description="Repos workspaces can mount, via the GitHub App. Install it on the GitHub account that owns your repositories." />

		{#if github.error && !github.status}
			<Banner tone="red">
				{github.error}
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => github.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !github.status}
			{@render skeletonRows(1)}
		{:else if !github.status.configured}
			<Banner tone="info">This Yard instance has no GitHub App set up. Each person connects with a personal access token instead, and can add any repository that token can see.</Banner>
		{:else}
			<SettingsPanel variant="list" data-installations>
				{#each github.installations as installation, i (installation.id)}
					<div class={["flex flex-wrap items-center gap-x-[11px] gap-y-[6px] px-[2px] py-[10px]", i > 0 && "border-t border-line-dim"]}>
						<span class="flex-none text-fg-3"><Icon name="github" size={16} /></span>
						<span class="flex min-w-[140px] flex-1 flex-wrap items-baseline gap-x-[8px]">
							<span class="font-mono text-[13px] font-semibold">{installation.accountLogin}</span>
							<span class="text-[12px] text-fg-4">{ACCOUNT_TYPE[installation.accountType] ?? installation.accountType}</span>
						</span>
						{#if installation.suspended}<Pill tone="amber">suspended</Pill>{:else}<Pill tone="green">installed</Pill>{/if}
						{#if orgState.isAdmin}<Button variant="ghost" size="xs" onclick={() => (removingInstallation = installation)}>Remove</Button>{/if}
					</div>
				{:else}
					<p class="m-0 px-[2px] py-[12px] text-[13px] leading-[1.5] text-fg-4">
						The GitHub App is not installed for {org.name} yet. {orgState.isAdmin ? "Install it to choose which repositories Yard can see." : "Ask an admin to install it."}
					</p>
				{/each}
				{#if orgState.isAdmin}
					<div class="flex flex-wrap items-center gap-[10px] border-t border-line-dim px-[2px] py-[10px]">
						<Button variant={github.installations.length ? "outline" : "primary"} size="sm" loading={github.busy === "install"} onclick={install}>
							{github.installations.length ? "Install on another account" : "Install GitHub App"}
						</Button>
						<span class="min-w-[180px] flex-1 text-[12px] text-fg-5">Opens GitHub, where you pick the account and its repositories.</span>
					</div>
				{/if}
			</SettingsPanel>
		{/if}

		<SettingsHeading title="Your GitHub account" description="Commits, pushes and pull requests are made as you." />
		<GithubAccount {github} next="/{org.slug}/settings/repositories" />

		<SettingsHeading title="Connected repositories" description="Any workspace in {org.name} can mount these. Workspaces read them; writable worktrees are only created inside a project." />
		{#if repos.error && !repos.loaded}
			<Banner tone="red">
				{repos.error}
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => repos.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !repos.loaded}
			{@render skeletonRows(2)}
		{:else if repos.repos.length === 0}
			<EmptyState size="page" title="No repositories connected">Add one below so workspaces can mount it.</EmptyState>
		{:else}
			<SettingsPanel variant="list" as="ul" data-repo-list>
				{#each repos.repos as repo, i (repo.id)}
					<li class={i > 0 ? "border-t border-line-dim" : ""}>
						<RepoRow fullName={repo.fullName} description={repo.description} private={repo.private} defaultBranch={repo.defaultBranch}>
							{#snippet trailing()}
								{#if orgState.isAdmin}
									<Button variant="ghost" size="xs" disabled={repos.busy === repo.id} onclick={() => (disconnecting = repo)}>Disconnect</Button>
								{/if}
							{/snippet}
						</RepoRow>
					</li>
				{/each}
			</SettingsPanel>
		{/if}

		{#if repos.loaded && repos.repos.length}
			<SettingsHeading title="Default apps" description="Apps a workspace starts with when it adds the repository. Workspaces change their own copy; saving one from a workspace's settings lands here too." />
			{#if orgApps.error}<Banner tone="red">{orgApps.error}</Banner>{/if}
			<SettingsPanel variant="list" as="ul" data-org-apps>
				{#each repos.repos as repo, i (repo.id)}
					{@const configs = orgApps.configs.get(repo.slug) ?? []}
					<li class={["flex flex-col gap-[4px] px-[2px] py-[10px]", i > 0 && "border-t border-line-dim"]} data-org-apps-repo={repo.slug}>
						<div class="flex flex-wrap items-center gap-[8px]">
							<span class="min-w-0 flex-1 truncate font-mono text-[13px] font-semibold">{repo.fullName}</span>
							{#if orgState.isAdmin}<Button variant="ghost" size="xs" onclick={() => orgApps.add(repo.slug)}>+ App</Button>{/if}
						</div>
						{#each configs as config (config.id)}
							<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] pl-[12px]">
								<span class="font-mono text-[12.5px]">{config.name}</span>
								<span class="min-w-0 flex-1 truncate text-[12px] text-fg-4">{config.spec.kind === "database" && config.spec.engine ? `database · ${config.spec.engine}` : config.spec.kind}{config.disabled ? " · hidden" : ""}</span>
								{#if orgState.isAdmin}
									<Button variant="ghost" size="xs" onclick={() => orgApps.edit(config)}>Edit</Button>
									<Button variant="ghost" size="xs" loading={orgApps.busy === config.id} onclick={() => void orgApps.remove(config)}>Delete</Button>
								{/if}
							</div>
						{:else}
							<span class="pl-[12px] text-[12px] text-fg-5">No default apps.</span>
						{/each}
					</li>
				{/each}
			</SettingsPanel>
		{/if}

		<SettingsHeading title="Add a repository" description="Connect a repository your GitHub account can see, or create a new one." />
		<AddRepoPanel {github} {repos} onreconnect={reconnect} />
	</div>

	{#if removingInstallation}
		<ConfirmDialog
			tone="danger"
			title={`Remove the installation on ${removingInstallation.accountLogin}?`}
			body={`Yard forgets this installation, and people who connected through the App no longer see ${removingInstallation.accountLogin}'s repositories here. Already connected repositories stay. The App itself stays installed on GitHub until you uninstall it there.`}
			confirmLabel="Remove"
			busy={github.busy === "remove"}
			onconfirm={confirmRemoveInstallation}
			oncancel={() => (removingInstallation = null)}
		/>
	{/if}

	{#if orgApps.editor}
		<ConfigDialog editor={orgApps.editor} onclose={() => (orgApps.editor = null)} />
	{/if}

	{#if disconnecting}
		<ConfirmDialog
			tone="danger"
			title={`Disconnect ${disconnecting.fullName}?`}
			body={`Workspaces in ${org.name} can no longer mount it. Nothing changes on GitHub.`}
			confirmLabel="Disconnect"
			busy={repos.busy === disconnecting.id}
			onconfirm={confirmDisconnect}
			oncancel={() => (disconnecting = null)}
		/>
	{/if}
{/if}
