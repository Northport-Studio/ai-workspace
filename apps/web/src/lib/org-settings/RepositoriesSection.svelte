<script lang="ts">
	/* Organization settings, Repositories: the GitHub App, your own GitHub account and the repositories connected. */
	import { Banner, Button, ConfirmDialog, EmptyState, Icon, ResourceRow, SettingsHeading, SettingsPanel, Skeleton, Status, Toggle } from "@yard/shared/ui";
	import ConfigDialog from "#lib/apps/ConfigDialog.svelte";
	import AddRepoPanel from "#lib/repos/AddRepoPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";
	import { RepositoriesSectionView } from "./repositories-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const org = $derived(orgState.org);
	const view = new RepositoriesSectionView(() => orgState);
	const { github, repos, orgApps, install, confirmRemoveInstallation, reconnect, confirmDisconnect, setPullsTo } = view;

	const ACCOUNT_TYPE: Record<string, string> = { Organization: "Organization", User: "Personal account" };
</script>

{#snippet skeletonRows(count: number)}
	<SettingsPanel variant="list" aria-busy="true" aria-label="Loading">
		{#each { length: count }, i (i)}
			<div class={["flex flex-col gap-[8px] px-[2px] py-[12px]", i > 0 && "border-t border-line"]}>
				<Skeleton width={i % 2 ? 150 : 190} />
				<Skeleton width={i % 2 ? 230 : 170} />
			</div>
		{/each}
	</SettingsPanel>
{/snippet}

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-repositories">
		<SettingsHeading first title="GitHub App" description="Repos workspaces can mount, via the GitHub App. Install it on the GitHub account that owns your repositories." />

		{#if github.error && !github.status}
			<Banner tone="red">
				{github.error}
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => github.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !github.status}
			{@render skeletonRows(1)}
		{:else if !github.status.configured}
			<Banner tone="info">This Yard instance has no GitHub App set up. Each person connects with a personal access token instead, and can add any repository that token can see.</Banner>
		{:else}
			<SettingsPanel variant="list" data-installations>
				{#each github.installations as installation, i (installation.id)}
					<div class={["flex flex-wrap items-center gap-x-[11px] gap-y-[6px] px-[2px] py-[10px]", i > 0 && "border-t border-line"]}>
						<span class="flex-none text-(--text-2)"><Icon name="github" size={16} /></span>
						<span class="flex min-w-[140px] flex-1 flex-wrap items-baseline gap-x-[8px]">
							<span class="text-(length:--text-md)/(--lh) font-semibold">{installation.accountLogin}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{ACCOUNT_TYPE[installation.accountType] ?? installation.accountType}</span>
						</span>
						{#if installation.suspended}<Status tone="warn" label="Suspended" />{:else}<Status tone="ok" label="Installed" />{/if}
						{#if orgState.isAdmin}<Button variant="ghost" size="sm" onclick={() => (view.removingInstallation = installation)}>Remove</Button>{/if}
					</div>
				{:else}
					<p class="m-0 px-[2px] py-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)">
						The GitHub App is not installed for {org.name} yet. {orgState.isAdmin ? "Install it to choose which repositories Yard can see." : "Ask an admin to install it."}
					</p>
				{/each}
				{#if orgState.isAdmin}
					<div class="flex flex-wrap items-center gap-[10px] border-t border-line px-[2px] py-[10px]">
						<Button variant={github.installations.length ? "secondary" : "primary"} size="sm" loading={github.busy === "install"} onclick={install}>
							{github.installations.length ? "Install on another account" : "Install GitHub App"}
						</Button>
						<span class="min-w-[180px] flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Opens GitHub, where you pick the account and its repositories.</span>
					</div>
				{/if}
			</SettingsPanel>
		{/if}

		<SettingsHeading title="Your GitHub account" description="Commits, pushes and pull requests are made as you." />
		<GithubAccount {github} next={view.back} />

		<SettingsHeading title="Connected repositories" description="Add these to a canvas in any workspace of {org.name}. Canvases read them; writable worktrees are only created inside a project." />
		{#if repos.error && !repos.loaded}
			<Banner tone="red">
				{repos.error}
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => repos.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !repos.loaded}
			{@render skeletonRows(2)}
		{:else if repos.repos.length === 0}
			<EmptyState size="page" title="No repositories connected">Add one below so workspaces can mount it.</EmptyState>
		{:else}
			<SettingsPanel variant="list" as="ul" data-repo-list>
				{#each repos.repos as repo, i (repo.id)}
					<li class={i > 0 ? "border-t border-line" : ""}>
						<ResourceRow class="py-[9px]" label={repo.fullName} mono meta={repo.description ?? undefined} icon={repo.private ? "lock" : "globe"} tag={repo.defaultBranch}>
							{#snippet trailing()}
								{#if orgState.isAdmin}
									<Button variant="ghost" size="sm" disabled={repos.busy === repo.id} onclick={() => (view.disconnecting = repo)}>Disconnect</Button>
								{/if}
							{/snippet}
						</ResourceRow>
						{#if repo.parent}
							<!-- A fork: its branches are pushed to it, its pull requests can go to what it was forked from. -->
							<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] px-[2px] pb-[10px] pl-[30px]" data-repo-fork={repo.slug}>
								<span class="min-w-[180px] flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
									Fork of <span class="font-mono text-fg">{repo.parent}</span>. Pull requests open on <span class="font-mono text-fg">{repo.pullsTo}</span>{repo.pullsTo === repo.parent ? ", from your fork's branch" : ""}.
								</span>
								{#if org.role !== "viewer"}
									<Toggle checked={repo.pullsTo === repo.parent} label={`Open pull requests on ${repo.parent}`} disabled={repos.busy === repo.id} onchange={(parent) => void setPullsTo(repo, parent)} />
								{/if}
							</div>
						{/if}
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
					<li class={["flex flex-col gap-[4px] px-[2px] py-[10px]", i > 0 && "border-t border-line"]} data-org-apps-repo={repo.slug}>
						<div class="flex flex-wrap items-center gap-[8px]">
							<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) font-semibold">{repo.fullName}</span>
							{#if orgState.isAdmin}<Button variant="ghost" size="sm" onclick={() => orgApps.add(repo.slug)}><Icon name="plus" size={16} />Add app</Button>{/if}
						</div>
						{#each configs as config (config.id)}
							<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] pl-[12px]">
								<span class="font-mono text-(length:--text-sm)/(--lh)">{config.name}</span>
								<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{config.spec.kind === "database" && config.spec.engine ? `Database, ${config.spec.engine}` : config.spec.kind.charAt(0).toUpperCase() + config.spec.kind.slice(1)}{config.disabled ? ", hidden" : ""}</span>
								{#if orgState.isAdmin}
									<Button variant="ghost" size="sm" onclick={() => orgApps.edit(config)}>Edit</Button>
									<Button variant="ghost" size="sm" loading={orgApps.busy === config.id} onclick={() => void orgApps.remove(config)}>Delete</Button>
								{/if}
							</div>
						{:else}
							<span class="pl-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)">No default apps.</span>
						{/each}
					</li>
				{/each}
			</SettingsPanel>
		{/if}

		<SettingsHeading title="Add a repository" description="Connect a repository your GitHub account can see, or create a new one." />
		<AddRepoPanel {github} {repos} onreconnect={reconnect} />
	</div>

	{#if view.removingInstallation}
		<ConfirmDialog
			tone="danger"
			title={`Remove the installation on ${view.removingInstallation.accountLogin}?`}
			body={`Yard forgets this installation, and people who connected through the App no longer see ${view.removingInstallation.accountLogin}'s repositories here. Already connected repositories stay. The App itself stays installed on GitHub until you uninstall it there.`}
			confirmLabel="Remove"
			busy={github.busy === "remove"}
			onconfirm={confirmRemoveInstallation}
			oncancel={() => (view.removingInstallation = null)}
		/>
	{/if}

	{#if orgApps.editor}
		<ConfigDialog editor={orgApps.editor} onclose={() => (orgApps.editor = null)} />
	{/if}

	{#if view.disconnecting}
		<ConfirmDialog
			tone="danger"
			title={`Disconnect ${view.disconnecting.fullName}?`}
			body={`Workspaces in ${org.name} can no longer mount it. Nothing changes on GitHub.`}
			confirmLabel="Disconnect"
			busy={repos.busy === view.disconnecting.id}
			onconfirm={confirmDisconnect}
			oncancel={() => (view.disconnecting = null)}
		/>
	{/if}
{/if}
