<script lang="ts">
	/* Org → GitHub app (O12). Stateless: the system is `./org-github.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, Icon, Skeleton } from "@yard/shared/ui";
	import { ACCOUNT_TYPE, type OrgGithubSystem } from "./org-github.svelte.ts";

	interface Props {
		system: OrgGithubSystem;
	}

	let { system }: Props = $props();
	const github = $derived(system.github);
	const org = $derived(system.orgState.org);

	onMount(system.mount);
</script>

{#if org}
	<div class="p-settings" data-org-section="github">
		<section class="p-setgroup" aria-labelledby="ogh-app">
			<div class="p-setgroup-head">
				<h2 id="ogh-app">Yard app installations</h2>
				<span class="p-c3">Which GitHub accounts' repositories {org.name} can reach</span>
				{#if system.isAdmin && github.status?.configured}
					<Button class="p-ml-auto" size="sm" icon="plus" variant={github.installations.length ? "secondary" : "primary"} loading={github.busy === "install"} onclick={system.install}>
						{github.installations.length ? "Install on another account" : "Install the Yard app"}
					</Button>
				{/if}
			</div>
			<div class="p-setgroup-body" data-installations>
				{#if github.error && !github.status}
					<div class="p-setting wide"><Alert tone="danger" title="GitHub did not answer">{github.error}</Alert></div>
				{:else if !github.status}
					<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
				{:else if !github.status.configured}
					<div class="p-setting wide"><Alert tone="info" title="No GitHub app on this Yard">Each person links GitHub with a personal access token instead, under You → GitHub.</Alert></div>
				{:else}
					{#each github.installations as installation (installation.id)}
						<div class="p-setting" data-installation={installation.accountLogin}>
							<div class="p-setting-text">
								<span class="p-setting-label ogh-name"><Icon name="github" class="p-i" />{installation.accountLogin} {#if installation.suspended}<Badge tone="warning">Suspended</Badge>{:else}<Badge tone="success">Installed</Badge>{/if}</span>
								<div class="p-setting-desc">{ACCOUNT_TYPE[installation.accountType] ?? installation.accountType}</div>
							</div>
							{#if system.isAdmin}<div class="p-setting-ctl"><Button size="sm" variant="ghost" onclick={() => (system.removing = installation)}>Remove</Button></div>{/if}
						</div>
					{:else}
						<div class="p-setting">
							<div class="p-setting-text">
								<span class="p-setting-label">Not installed yet</span>
								<div class="p-setting-desc">{system.isAdmin ? "Install it on the GitHub account that owns your repositories; GitHub asks which ones." : "Ask an admin to install it."}</div>
							</div>
						</div>
					{/each}
				{/if}
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="ogh-push">
			<div class="p-setgroup-head"><h2 id="ogh-push">Who pushes</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting" data-push-identity>
					<div class="p-setting-text"><span class="p-setting-label">{github.me?.connected && github.me.login ? `@${github.me.login}` : "The Yard app"}</span><div class="p-setting-desc">{system.pushNote}</div></div>
					<div class="p-setting-ctl"><Button size="sm" variant="ghost" href={`/${org.slug}/settings/github-accounts`}>Your GitHub accounts</Button></div>
				</div>
			</div>
		</section>
	</div>

	{#if system.removing}
		<ConfirmDialog
			tone="danger"
			title={`Remove the installation on ${system.removing.accountLogin}?`}
			body={`Yard forgets this installation, and ${system.removing.accountLogin}'s repositories can no longer be added here. Repositories already added stay. The app stays installed on GitHub until you uninstall it there.`}
			confirmLabel="Remove"
			busy={github.busy === "remove"}
			onconfirm={system.confirmRemove}
			oncancel={() => (system.removing = null)}
		/>
	{/if}
{/if}

<style>
	.ogh-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
</style>
