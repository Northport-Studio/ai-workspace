<script lang="ts">
	/*
	 * "Connect a repository" over a workspace page: the same steps as Settings → Repositories (the GitHub App, the
	 * person's GitHub account, connect or create), so a canvas with nothing to add does not have to be left. A repository
	 * the organization has connected already, from before this workspace, is added to the workspace from here.
	 */
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal, ResourceRow, SettingsPanel } from "@yard/shared/ui";
	import GithubAccount from "./GithubAccount.svelte";
	import AddRepoPanel from "./AddRepoPanel.svelte";
	import { connectReposDialog } from "./connect-repos-dialog.svelte.ts";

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

	const dialog = connectReposDialog(() => ({ orgId, workspaceId, canEdit, next }));
	const { github, repos, add, install, reconnect } = dialog;
	const needsApp = $derived(dialog.needsApp);
	const inWorkspace = $derived(dialog.inWorkspace);
	const adding = $derived(dialog.adding);
	const workspace = $derived(dialog.workspace);
	const unlisted = $derived(dialog.unlisted);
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
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{inWorkspace.size === 0 ? "None in this workspace yet" : `${inWorkspace.size} in this workspace`}</span>
		<Button variant="secondary" size="sm" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
