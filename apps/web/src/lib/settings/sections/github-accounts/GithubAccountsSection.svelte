<script lang="ts">
	/* You → GitHub accounts (O12). Stateless: the system is `./github-accounts.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuItem, Modal, Skeleton, TextField } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { connectionName, type GithubAccountsSystem, type GithubConnection, type GithubConnectionRepo } from "./github-accounts.svelte.ts";

	interface Props {
		system: GithubAccountsSystem;
	}

	let { system }: Props = $props();
	// ui-state: which row's menu is open, and the button it hangs off
	let menu = $state<{ connection: GithubConnection; anchor: HTMLElement } | null>(null);

	onMount(system.mount);
</script>

{#snippet repoList(repos: GithubConnectionRepo[])}
	{#if repos.length === 0}
		<p class="p-c2 gh-none">No repositories use this account.</p>
	{:else}
		<ul class="gh-repos">
			{#each repos as repo (repo.id)}
				<li class="p-machine"><span class="p-machine-name"><span class="p-mono">{repo.fullName}</span><span class="p-c3">{repo.projects.length ? repo.projects.map((p) => p.name).join(", ") : repo.orgSlug}</span></span></li>
			{/each}
		</ul>
	{/if}
{/snippet}

<div class="p-settings" data-you-section="github-accounts">
	<section class="p-setgroup" aria-labelledby="gh-accounts">
		<div class="p-setgroup-head">
			<h2 id="gh-accounts">GitHub accounts</h2>
			<span class="p-c3">{system.connections.length} linked</span>
			<Button class="p-ml-auto" size="sm" icon="plus" loading={system.busy === "link"} disabled={!!system.busy} onclick={system.link}>Link another account</Button>
		</div>
		<div class="p-setgroup-body">
			{#if system.error}
				<div class="p-setting wide"><Alert tone="danger" title="GitHub accounts did not load">{system.error}</Alert></div>
			{:else if !system.loaded}
				<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
			{:else if system.connections.length === 0}
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">No GitHub account linked</span><div class="p-setting-desc">Link one so agents push and open pull requests as you</div></div>
					<div class="p-setting-ctl"><Button size="sm" variant="primary" icon="github" loading={system.busy === "link"} onclick={system.link}>Link GitHub</Button></div>
				</div>
			{:else}
				{#each system.connections as c (c.id)}
					<div class="p-setting" data-github-connection={c.login} data-default={c.isDefault || undefined}>
						<div class="p-setting-text">
							<span class="p-setting-label gh-name">
								<Icon name="github" class="p-i" />
								{connectionName(c)}
								{#if c.label}<span class="p-c3">@{c.login}</span>{/if}
								{#if c.isDefault}<Badge tone="accent">Default</Badge>{/if}
								{#if !c.usable}<Badge tone="warning">Reconnect</Badge>{/if}
								{#if c.kind === "pat"}<Badge tone="outline">Token</Badge>{/if}
							</span>
							<div class="p-setting-desc">
								Commits as {c.email}{#if c.repoCount !== undefined}, {c.repoCount} {c.repoCount === 1 ? "repository" : "repositories"}{/if}, linked {relativeTime(c.createdAt)}
							</div>
						</div>
						<div class="p-setting-ctl">
							{#if !c.usable}<Button size="sm" onclick={system.link}>Reconnect</Button>{/if}
							<IconButton label={`Actions for ${connectionName(c)}`} haspopup="menu" expanded={menu?.connection.id === c.id} onclick={(e) => (menu = { connection: c, anchor: e.currentTarget as HTMLElement })}>
								<Icon name="ellipsis" class="p-i" />
							</IconButton>
						</div>
					</div>
				{/each}
			{/if}
		</div>
	</section>

	<section class="p-setgroup" aria-labelledby="gh-push">
		<div class="p-setgroup-head"><h2 id="gh-push">Who pushes</h2></div>
		<div class="p-setgroup-body">
			<div class="p-setting" data-push-identity>
				<div class="p-setting-text">
					<span class="p-setting-label">{system.defaultConnection ? `@${system.defaultConnection.login}` : "Your organization's Yard app"}</span>
					<div class="p-setting-desc">{system.pushNote}</div>
				</div>
				{#if system.manageUrl}
					<div class="p-setting-ctl"><Button size="sm" variant="ghost" icon="external-link" href={system.manageUrl}>Yard app access on GitHub</Button></div>
				{/if}
			</div>
		</div>
	</section>
</div>

{#if menu}
	{@const c = menu.connection}
	<Menu anchor={menu.anchor} placement="bottom-end" label={`Actions for ${connectionName(c)}`} onclose={() => (menu = null)}>
		<MenuItem icon="star" disabled={c.isDefault} onselect={() => system.makeDefault(c)}>Make default</MenuItem>
		<MenuItem icon="folder-git-2" onselect={() => system.showRepos(c)}>Show repositories</MenuItem>
		<MenuItem icon="pencil" onselect={() => system.startRename(c)}>Rename</MenuItem>
		<MenuItem icon="external-link" onselect={() => window.open(`https://github.com/${c.login}`, "_blank", "noopener")}>Open on GitHub</MenuItem>
		<MenuItem icon="unlink" tone="danger" onselect={() => system.startUnlink(c)}>Unlink</MenuItem>
	</Menu>
{/if}

{#if system.renaming}
	{@const draft = system.renaming}
	<Modal width={420} label="Rename GitHub account" onclose={() => (system.renaming = null)}>
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void system.saveRename();
			}}
		>
			<DialogHeader title="Rename GitHub account" description="A name for this account in Yard, such as Work. Empty shows its login." />
			<DialogBody><TextField label="Name" autofocus value={draft.label} oninput={(v) => (draft.label = v)} /></DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (system.renaming = null)}>Cancel</Button>
				<Button variant="primary" type="submit" size="sm" loading={system.busy === `rename:${draft.id}`}>Save</Button>
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if system.showing}
	{@const shown = system.showing}
	<Modal width={480} label={`Repositories for ${connectionName(shown.connection)}`} onclose={() => (system.showing = null)}>
		<DialogHeader title={`Repositories using ${connectionName(shown.connection)}`} description="Added with this account, or pushed as it in a project." />
		<DialogBody>{@render repoList(shown.repos)}</DialogBody>
		<DialogFooter><Button size="sm" onclick={() => (system.showing = null)}>Close</Button></DialogFooter>
	</Modal>
{/if}

{#if system.unlinking}
	{@const target = system.unlinking}
	<ConfirmDialog
		tone="danger"
		title={`Unlink ${connectionName(target.connection)}?`}
		body={target.connection.isDefault && system.connections.length > 1 ? "Agents stop pushing as this account; your next account becomes the default." : system.connections.length === 1 ? "Agents stop pushing as you; pushes go out as your organization's Yard app. Repositories only this account could read are removed." : "Agents stop pushing as this account."}
		confirmLabel="Unlink"
		busy={system.busy === `unlink:${target.connection.id}`}
		onconfirm={system.confirmUnlink}
		oncancel={() => (system.unlinking = null)}
	>
		{@render repoList(target.repos)}
	</ConfirmDialog>
{/if}

<style>
	.gh-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.gh-repos {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.gh-none {
		margin: 0;
	}
</style>
