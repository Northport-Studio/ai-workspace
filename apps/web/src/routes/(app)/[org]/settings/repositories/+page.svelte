<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ConfirmDialog, EmptyState, Icon, Pill, RepoRow, Skeleton, Spinner, TextField, Toggle } from "@yard/shared/ui";
	import { githubResultText, type GithubInstallation, GithubState } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type Repo, ReposState } from "#lib/state/repos.svelte.ts";
	import { pendingSetup } from "#lib/state/setup.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "../../../GithubAccount.svelte";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const github = new GithubState(() => orgState.org?.id);
	const repos = new ReposState(() => orgState.org?.id);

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
	let newName = $state("");
	let newPrivate = $state(true);
	let createError = $state<string | null>(null);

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

	async function connect(fullName: string) {
		if (await repos.connect(fullName)) toasts.show(`Connected ${fullName}`);
		else toasts.show(repos.error ?? "Could not connect the repository", "error");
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

	async function create(event: SubmitEvent) {
		event.preventDefault();
		const name = newName.trim();
		if (!/^[A-Za-z0-9_.-]{1,100}$/.test(name)) {
			createError = "Use letters, numbers, dashes, dots and underscores.";
			return;
		}
		createError = null;
		if (await repos.create(name, newPrivate)) {
			newName = "";
			toasts.show(`Created and connected ${name}`);
		} else createError = repos.error;
	}
</script>

<svelte:head><title>Repositories · Settings · {org?.name ?? "Yard"}</title></svelte:head>

{#snippet skeletonRows(count: number)}
	<div class="flex flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[4px]" aria-busy="true" aria-label="Loading">
		{#each { length: count }, i (i)}
			<div class={["flex flex-col gap-[8px] px-[2px] py-[12px]", i > 0 && "border-t border-line-dim"]}>
				<Skeleton width={i % 2 ? 150 : 190} />
				<Skeleton width={i % 2 ? 230 : 170} />
			</div>
		{/each}
	</div>
{/snippet}

{#if org}
	<div class="contents" data-page="settings-repositories">
		<h2 class="m-0 text-[18px] font-semibold leading-[normal]">GitHub App</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Repos workspaces can mount, via the GitHub App. Install it on the GitHub account that owns your repositories.</p>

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
			<div class="flex flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[4px]" data-installations>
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
			</div>
		{/if}

		<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Your GitHub account</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Commits, pushes and pull requests are made as you.</p>
		<GithubAccount {github} next="/{org.slug}/settings/repositories" />

		<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Connected repositories</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Any workspace in {org.name} can mount these. Workspaces read them; writable worktrees are only created inside a project.</p>
		{#if repos.error && !repos.loaded}
			<Banner tone="red">
				{repos.error}
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => repos.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !repos.loaded}
			{@render skeletonRows(2)}
		{:else if repos.repos.length === 0}
			<EmptyState class="rounded-[12px]! p-[16px]! text-[13px]!" title="No repositories connected">Add one below so workspaces can mount it.</EmptyState>
		{:else}
			<ul class="m-0 flex list-none flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[4px]" data-repo-list>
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
			</ul>
		{/if}

		<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Add a repository</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Connect a repository your GitHub account can see, or create a new one.</p>
		{#if !repos.availableLoaded}
			{@render skeletonRows(2)}
		{:else if repos.needsGithub && github.needsRenewal}
			<div data-github-renew>
				<EmptyState class="rounded-[12px]! p-[16px]! text-[13px]!" title="Your GitHub connection needs to be renewed">
					Yard can no longer use the GitHub connection{github.me?.login ? ` of @${github.me.login}` : ""}, so it cannot list your repositories. {github.configured && github.me?.kind !== "pat" ? "Reconnect, and they show up here again." : "Save a new token above, and they show up here again."}
					{#snippet action()}
						{#if github.configured && github.me?.kind !== "pat"}<Button size="sm" loading={github.busy === "connect"} onclick={reconnect}>Reconnect</Button>{/if}
					{/snippet}
				</EmptyState>
			</div>
		{:else if repos.needsGithub}
			<EmptyState class="rounded-[12px]! p-[16px]! text-[13px]!" title="Connect your GitHub account">
				Yard lists the repositories you can see on GitHub. Connect your account above, and they show up here.
			</EmptyState>
		{:else}
			<div class="flex flex-col gap-[12px] rounded-[12px] border border-line bg-surface-2 p-[14px]" data-repo-add>
				<div class="relative">
					<TextField size="sm" type="search" name="repo-search" autocomplete="off" placeholder="Search repositories" value={repos.query} oninput={(v) => repos.search(v)} />
					{#if repos.searching}<span class="pointer-events-none absolute right-[11px] top-1/2 grid -translate-y-1/2 place-items-center"><Spinner size={11} /></span>{/if}
				</div>
				{#if repos.availableError}
					<Banner tone="red">{repos.availableError}</Banner>
				{:else if repos.available.length === 0}
					<p class="m-0 text-[12.5px] leading-[1.5] text-fg-4">
						{#if repos.query.trim()}
							No repository matches “{repos.query.trim()}”.
						{:else if github.me?.kind === "pat"}
							Your token cannot see any repository.
						{:else}
							No repositories to show. The GitHub App has to be installed on the account that owns them, with access to the ones you want.
						{/if}
					</p>
				{:else}
					<ul class="m-0 -my-[4px] flex max-h-[340px] list-none flex-col overflow-y-auto p-0">
						{#each repos.available as repo, i (repo.fullName)}
							<li class={i > 0 ? "border-t border-line-dim" : ""}>
								<RepoRow fullName={repo.fullName} description={repo.description} private={repo.private} defaultBranch={repo.defaultBranch}>
									{#snippet trailing()}
										{#if repo.connected}
											<span class="px-[9px] text-[12px] text-fg-4">Connected</span>
										{:else}
											<Button variant="soft" size="xs" loading={repos.busy === repo.fullName} disabled={repos.busy !== null} onclick={() => connect(repo.fullName)}>Connect</Button>
										{/if}
									{/snippet}
								</RepoRow>
							</li>
						{/each}
					</ul>
				{/if}

				<form class="flex flex-col gap-[10px] border-t border-line pt-[14px]" onsubmit={create}>
					<div class="flex flex-col gap-[3px]">
						<span class="text-[14px] font-medium">Create a new repository</span>
						<span class="text-[12px] text-fg-4">
							Created on GitHub{github.installations[0] ? ` under ${github.installations[0].accountLogin}` : ""} with an empty first commit, then connected.
						</span>
					</div>
					<div class="flex flex-wrap items-start gap-x-[12px] gap-y-[10px]">
						<TextField class="min-w-[180px] flex-1" size="sm" mono name="repo-name" autocomplete="off" placeholder="new-repository" error={createError} value={newName} oninput={(v) => ((newName = v), (createError = null))} />
						<span class="flex h-[38px] flex-none items-center gap-[8px] text-[12.5px] text-fg-3">
							<Toggle checked={newPrivate} label="Private repository" onchange={(v) => (newPrivate = v)} />
							<span aria-hidden="true">{newPrivate ? "Private" : "Public"}</span>
						</span>
						<Button type="submit" size="sm" class="h-[38px]" loading={repos.busy === "create"} disabled={!newName.trim() || repos.busy !== null}>Create</Button>
					</div>
				</form>
			</div>
		{/if}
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
