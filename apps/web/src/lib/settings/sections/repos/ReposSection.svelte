<script lang="ts">
	/* Org → Repos (O18). Stateless: the system is `./repos.svelte.ts`; adding one is AddRepoPanel's. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, Icon, Skeleton, Switch, TextField } from "@yard/shared/ui";
	import ConfigDialog from "#lib/apps/ConfigDialog.svelte";
	import AddRepoPanel from "#lib/repos/AddRepoPanel.svelte";
	import type { ReposSystem } from "./repos.svelte.ts";

	interface Props {
		system: ReposSystem;
	}

	let { system }: Props = $props();
	const repos = $derived(system.repos);
	const orgApps = $derived(system.orgApps);
	const org = $derived(system.orgState.org);

	const kind = (spec: { kind: string; engine?: string | null }) => (spec.kind === "database" && spec.engine ? `Database, ${spec.engine}` : spec.kind.charAt(0).toUpperCase() + spec.kind.slice(1));

	onMount(system.mount);
</script>

{#if org}
	<div class="p-settings" data-org-section="repos">
		<section class="p-setgroup" aria-labelledby="rp-list">
			<div class="p-setgroup-head">
				<h2 id="rp-list">Repositories</h2>
				<span class="p-c3">{repos.repos.length} connected to {org.name}</span>
				{#if repos.repos.length > 6}<span class="p-ml-auto"><TextField size="sm" ariaLabel="Find a repository" icon="search" value={system.query} oninput={(v) => (system.query = v)} /></span>{/if}
			</div>
			<div class="p-setgroup-body" data-repo-list>
				{#if repos.error && !repos.loaded}
					<div class="p-setting wide"><Alert tone="danger" title="Repositories did not load">{repos.error}</Alert></div>
				{:else if !repos.loaded}
					<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
				{:else if repos.repos.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No repositories yet</span><div class="p-setting-desc">Add one below; a project then mounts it as a worktree</div></div></div>
				{/if}
				{#each system.shown as repo (repo.id)}
					{@const configs = orgApps.configs.get(repo.slug) ?? []}
					<div class="p-setting" data-repo={repo.slug}>
						<div class="p-setting-text">
							<span class="p-setting-label rp-name">
								<Icon name={repo.private ? "lock" : "globe"} class="p-i" />
								<span class="p-mono">{repo.fullName}</span>
								<Badge tone="outline">{repo.defaultBranch}</Badge>
								{#if repo.parent}<Badge tone="neutral">Fork</Badge>{/if}
							</span>
							<div class="p-setting-desc">
								{repo.description ?? ""}{#if configs.length}{repo.description ? " · " : ""}Default apps: {configs.map((c) => `${c.name} (${kind(c.spec)})`).join(", ")}{/if}
							</div>
							{#if repo.parent}
								<div class="p-setting-desc rp-fork" data-repo-fork={repo.slug}>
									Fork of <span class="p-mono">{repo.parent}</span>; pull requests open on <span class="p-mono">{repo.pullsTo}</span>
									{#if system.canWrite}<Switch label={`Open pull requests on ${repo.parent}`} checked={repo.pullsTo === repo.parent} disabled={repos.busy === repo.id} onchange={(on) => void system.setPullsTo(repo, on)} />{/if}
								</div>
							{/if}
						</div>
						{#if system.isAdmin}
							<div class="p-setting-ctl">
								<Button size="sm" variant="ghost" icon="plus" onclick={() => orgApps.add(repo.slug)}>Default app</Button>
								<Button size="sm" variant="danger-ghost" disabled={repos.busy === repo.id} onclick={() => (system.disconnecting = repo)}>Disconnect</Button>
							</div>
						{/if}
					</div>
					{#if system.isAdmin}
						{#each configs as config (config.id)}
							<div class="p-setting rp-app" data-org-app={config.name}>
								<div class="p-setting-text"><span class="p-setting-label p-mono">{config.name}</span><div class="p-setting-desc">{kind(config.spec)}{config.disabled ? ", hidden" : ""}</div></div>
								<div class="p-setting-ctl">
									<Button size="sm" variant="ghost" onclick={() => orgApps.edit(config)}>Edit</Button>
									<Button size="sm" variant="ghost" loading={orgApps.busy === config.id} onclick={() => void orgApps.remove(config)}>Delete</Button>
								</div>
							</div>
						{/each}
					{/if}
				{/each}
				{#if orgApps.error}<div class="p-setting wide"><Alert tone="danger" title="Default apps">{orgApps.error}</Alert></div>{/if}
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="rp-add">
			<div class="p-setgroup-head"><h2 id="rp-add">Add a repository</h2><span class="p-c3">One your GitHub account can see, or a new one</span></div>
			<div class="p-setgroup-body"><div class="p-setting wide"><AddRepoPanel github={system.github} {repos} onreconnect={system.reconnect} /></div></div>
		</section>
	</div>

	{#if orgApps.editor}
		<ConfigDialog editor={orgApps.editor} onclose={() => (orgApps.editor = null)} />
	{/if}

	{#if system.disconnecting}
		<ConfirmDialog
			tone="danger"
			title={`Disconnect ${system.disconnecting.fullName}?`}
			body={`Projects in ${org.name} can no longer mount it. Nothing changes on GitHub.`}
			confirmLabel="Disconnect"
			busy={repos.busy === system.disconnecting.id}
			onconfirm={system.confirmDisconnect}
			oncancel={() => (system.disconnecting = null)}
		/>
	{/if}
{/if}

<style>
	.rp-name {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.rp-fork {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 4px;
	}
	.rp-app {
		padding-left: 28px;
	}
</style>
