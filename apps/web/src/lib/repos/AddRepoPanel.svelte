<script lang="ts">
	/*
	 * "Add a repository": what the caller's GitHub account can see, to connect, and a new repository to create.
	 * Settings → Repositories and the canvas's "Connect a repository" dialog both show it. Over a workspace, a repository
	 * the organization has connected already is added to that workspace from here.
	 */
	import { Banner, Button, EmptyState, ResourceRow, SettingsPanel, Skeleton, Spinner, Status, TextField, Toggle } from "@yard/shared/ui";
	import type { GithubState } from "#lib/state/github.svelte.ts";
	import type { ReposState } from "#lib/state/repos.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		/** The caller's GitHub connection: whether there is anything to list. */
		github: GithubState;
		/** Owns the lists; this panel only drives it. */
		repos: ReposState;
		/** "Reconnect" on a GitHub connection that needs renewing. */
		onreconnect: () => void;
		/** Over a workspace: what it has, and adding one of the organization's repositories to it. */
		workspace?: {
			has: (fullName: string) => boolean;
			/** The full name being added. */
			busy: string | null;
			add: (fullName: string) => void;
		};
	}

	let { github, repos, onreconnect, workspace }: Props = $props();

	let newName = $state("");
	let newPrivate = $state(true);
	let createError = $state<string | null>(null);

	async function connect(fullName: string) {
		if (await repos.connect(fullName)) toasts.show(`Connected ${fullName}`);
		else toasts.show(repos.error ?? "Could not connect the repository", "error");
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

{#if !repos.availableLoaded}
	<SettingsPanel variant="list" aria-busy="true" aria-label="Loading">
		{#each { length: 2 }, i (i)}
			<div class={["flex flex-col gap-[8px] px-[2px] py-[12px]", i > 0 && "border-t border-line"]}>
				<Skeleton width={i % 2 ? 150 : 190} />
				<Skeleton width={i % 2 ? 230 : 170} />
			</div>
		{/each}
	</SettingsPanel>
{:else if repos.needsGithub && github.needsRenewal}
	<div data-github-renew>
		<EmptyState size="page" title="Your GitHub connection needs to be renewed">
			Yard can no longer use the GitHub connection{github.me?.login ? ` of @${github.me.login}` : ""}, so it cannot list your repositories. {github.configured && github.me?.kind !== "pat" ? "Reconnect, and they show up here again." : "Save a new token above, and they show up here again."}
			{#snippet action()}
				{#if github.configured && github.me?.kind !== "pat"}<Button variant="secondary" size="sm" loading={github.busy === "connect"} onclick={onreconnect}>Reconnect</Button>{/if}
			{/snippet}
		</EmptyState>
	</div>
{:else if repos.needsGithub}
	<EmptyState size="page" title="Connect your GitHub account">
		Yard lists the repositories you can see on GitHub. Connect your account above, and they show up here.
	</EmptyState>
{:else}
	<SettingsPanel data-repo-add>
		<div class="relative">
			<TextField size="sm" type="search" name="repo-search" autocomplete="off" placeholder="Search repositories" value={repos.query} oninput={(v) => repos.search(v)} />
			{#if repos.searching}<span class="pointer-events-none absolute right-[11px] top-1/2 grid -translate-y-1/2 place-items-center"><Spinner size={11} /></span>{/if}
		</div>
		{#if repos.availableError}
			<Banner tone="red">{repos.availableError}</Banner>
		{:else if repos.available.length === 0}
			<p class="m-0 text-small text-fg-muted">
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
					<li class={i > 0 ? "border-t border-line" : ""}>
						<ResourceRow class="py-[9px]" label={repo.fullName} mono meta={repo.description ?? undefined} icon={repo.private ? "lock" : "globe"} tag={repo.defaultBranch}>
							{#snippet trailing()}
								{#if repo.connected && workspace?.has(repo.fullName)}
									<Status variant="plain" label="Added" tone="ok" class="px-[9px]" />
								{:else if repo.connected && workspace}
									<Button variant="secondary" size="sm" loading={workspace.busy === repo.fullName} disabled={workspace.busy !== null} onclick={() => workspace.add(repo.fullName)}>Add</Button>
								{:else if repo.connected}
									<Status variant="plain" label="Connected" tone="ok" class="px-[9px]" />
								{:else}
									<Button variant="secondary" size="sm" loading={repos.busy === repo.fullName} disabled={repos.busy !== null} onclick={() => connect(repo.fullName)}>Connect</Button>
								{/if}
							{/snippet}
						</ResourceRow>
					</li>
				{/each}
			</ul>
		{/if}

		<form class="flex flex-col gap-[10px] border-t border-line pt-[14px]" onsubmit={create}>
			<div class="flex flex-col gap-[3px]">
				<span class="text-small font-medium">Create a new repository</span>
				<span class="text-small text-fg-muted">
					Created on GitHub{github.installations[0] ? ` under ${github.installations[0].accountLogin}` : ""} with an empty first commit, then connected.
				</span>
			</div>
			<div class="flex flex-wrap items-start gap-x-[12px] gap-y-[10px]">
				<TextField class="min-w-[180px] flex-1" size="sm" mono name="repo-name" autocomplete="off" placeholder="new-repository" error={createError} value={newName} oninput={(v) => ((newName = v), (createError = null))} />
				<span class="flex h-[38px] flex-none items-center gap-[8px] text-small text-fg-muted">
					<Toggle checked={newPrivate} label="Private repository" onchange={(v) => (newPrivate = v)} />
					<span aria-hidden="true">{newPrivate ? "Private" : "Public"}</span>
				</span>
				<Button variant="secondary" type="submit" size="sm" class="h-[38px]" loading={repos.busy === "create"} disabled={!newName.trim() || repos.busy !== null}>Create</Button>
			</div>
		</form>
	</SettingsPanel>
{/if}
