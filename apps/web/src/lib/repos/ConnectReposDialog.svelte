<script lang="ts">
	/*
	 * "Connect a repository" over a workspace page: the same steps as Settings → Repositories (the GitHub App, the
	 * person's GitHub account, connect or create), so a canvas with nothing to add does not have to be left. A repository
	 * the organization has connected already, from before this workspace, is added to the workspace from here.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal, ResourceRow, SettingsPanel } from "@yard/shared/ui";
	import GithubAccount from "./GithubAccount.svelte";
	import { GithubState } from "#lib/state/github.svelte.ts";
	import { ReposState } from "#lib/state/repos.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { WorkspaceRepositories } from "#lib/settings/repositories.svelte.ts";
	import AddRepoPanel from "./AddRepoPanel.svelte";

	interface Props {
		orgId: string;
		orgName: string;
		/** The workspace the dialog is over: its repositories, and adding the organization's to it. */
		workspaceId: string;
		/** May add repositories to the workspace. */
		canEdit: boolean;
		/** Only admins may install the GitHub App. */
		isAdmin: boolean;
		/** Path GitHub sends the browser back to: this page, with the dialog open. */
		next: string;
		onclose: () => void;
	}

	let { orgId, orgName, workspaceId, canEdit, isAdmin, next, onclose }: Props = $props();

	const github = new GithubState(() => orgId);
	const repos = new ReposState(() => orgId);
	const mounted = untrack(() => new WorkspaceRepositories(workspaceId, orgId));

	$effect(() => {
		if (!orgId) return;
		untrack(() => {
			void github.load();
			void repos.load();
			void mounted.load();
		});
		return () => repos.dispose();
	});

	// What can be connected depends on who is connected: read it once that is known, and again when it changes.
	$effect(() => {
		const me = github.me;
		if (!me) return;
		untrack(() => (me.connected && me.usable !== false ? void repos.loadAvailable() : repos.markUnconnected()));
	});

	const needsApp = $derived(!!github.status?.configured && github.installations.length === 0);
	const inWorkspace = $derived(new Set(mounted.repos.map((entry) => entry.repo.fullName)));
	const adding = $derived(mounted.adding ? (repos.repos.find((repo) => repo.id === mounted.adding)?.fullName ?? mounted.adding) : null);
	const workspace = $derived(
		canEdit && !mounted.loading ? { has: (fullName: string) => inWorkspace.has(fullName), busy: adding, add: (fullName: string) => void add(fullName) } : undefined,
	);
	// Connected to the organization, not in this workspace, and not in the GitHub list below (no GitHub connection, or an account that cannot see it).
	const unlisted = $derived(
		workspace && repos.availableLoaded && !repos.query.trim() ? repos.repos.filter((repo) => !inWorkspace.has(repo.fullName) && !repos.available.some((a) => a.fullName === repo.fullName)) : [],
	);

	async function add(fullName: string) {
		const repo = repos.repos.find((r) => r.fullName === fullName);
		if (!repo) return;
		if (await mounted.add(repo.id)) toasts.show(`Added ${fullName} to the workspace`);
		else toasts.show(mounted.error ?? "Could not add the repository", "error");
	}

	async function install() {
		if (!(await github.install(next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function reconnect() {
		if (!(await github.connect(next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}
</script>

<Modal width={560} height={620} sheet label="Connect a repository" {onclose}>
	<DialogHeader title="Connect a repository" description="Add one of {orgName}'s repositories to this workspace, or connect another from GitHub." />
	<DialogBody class="flex-1 gap-[14px] py-[10px]">
		{#if github.error && !github.status}
			<Banner tone="red">
				{github.error}
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => github.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if needsApp}
			<div data-connect-install>
				<Banner tone="info">
					{isAdmin ? "Install the GitHub App on the account that owns your repositories to choose which ones Yard can see." : "The GitHub App is not installed for this organization yet. Ask an admin to install it."}
					{#snippet action()}
						{#if isAdmin}<Button variant="primary" size="sm" loading={github.busy === "install"} onclick={install}>Install GitHub App</Button>{/if}
					{/snippet}
				</Banner>
			</div>
		{/if}
		{#if github.me && !github.usable}
			<GithubAccount {github} {next} />
		{/if}
		{#if unlisted.length > 0}
			<SettingsPanel variant="list" as="ul" aria-label="Connected to {orgName}" data-repo-org>
				{#each unlisted as repo, i (repo.id)}
					<li class={i > 0 ? "border-t border-line" : ""}>
						<ResourceRow class="py-[9px]" label={repo.fullName} mono meta={repo.description ?? undefined} icon={repo.private ? "lock" : "globe"} tag={repo.defaultBranch}>
							{#snippet trailing()}
								<Button variant="secondary" size="sm" loading={adding === repo.fullName} disabled={adding !== null} onclick={() => add(repo.fullName)}>Add</Button>
							{/snippet}
						</ResourceRow>
					</li>
				{/each}
			</SettingsPanel>
		{/if}
		<AddRepoPanel {github} {repos} {workspace} onreconnect={reconnect} />
	</DialogBody>
	<DialogFooter justify="between">
		<span class="text-small text-fg-muted">{inWorkspace.size === 0 ? "None in this workspace yet" : `${inWorkspace.size} in this workspace`}</span>
		<Button variant="secondary" size="sm" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
