<script lang="ts">
	/*
	 * Organization settings, Vault (decision 22): the key this organization's secrets are sealed to. Only runners that
	 * hold it can open them; Yard's API stores them sealed and cannot. Admins approve and revoke runners here.
	 */
	import { Banner, Button, ConfirmDialog, RunnerVaultApproval, SettingsHeading, SettingRow, SettingsPanel, Status, Tag } from "@yard/shared/ui";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import type { VaultHolder } from "#lib/state/vault.svelte.ts";
	import LoginsCard from "#lib/vault/LoginsCard.svelte";
	import SecretsCard from "#lib/vault/SecretsCard.svelte";
	import { VaultSectionView } from "./vault-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const view = new VaultSectionView(() => orgState);
	const { vault, names, setUp, approve, confirmRotate, confirmReset, confirmRevoke } = view;

	const SCOPE: Record<VaultHolder["scope"], string> = { org: "Organization", personal: "Personal", official: "Official" };

	/** What a holder row says under its name: the failure first, then whether it waits or which key it has. */
	function holderMeta(holder: VaultHolder): string {
		if (holder.error) return holder.error;
		if (!holder.ready) return "Approved, waiting for a computer that holds the vault to come online";
		if (holder.online && !holder.loaded) return `Key ${holder.fingerprint ?? ""}, not loaded yet`;
		return `Key ${holder.fingerprint ?? ""}`;
	}
</script>

<div class="flex w-full min-w-0 max-w-[640px] flex-col gap-3" data-page="settings-vault">
	<SettingsHeading
		first
		title="Vault"
		description="Secrets you store (agent sign-ins and API keys, app and monitor secrets, database URLs, bucket keys, webhooks) are sealed in your browser to this key. Only computers that hold the vault can open them; Yard's servers store them sealed and cannot."
	/>

	{#if vault.data?.legacySecrets}
		<div data-vault-legacy={vault.data.legacySecrets}><Banner tone="info">
			{vault.data.legacySecrets === 1 ? "1 secret" : `${vault.data.legacySecrets} secrets`} stored before the vault {vault.data.legacySecrets === 1 ? "is" : "are"} still kept by Yard's servers. {vault.data.vault ? "They are sealed into the vault as soon as a computer that holds it is online." : "Connect a computer: it sets up the vault, and they are sealed into it."}
		</Banner></div>
	{/if}

	{#if vault.data && !vault.data.vault}
		<Banner tone="info">
			No vault yet. It is made by the first organization computer that connects{vault.data.canManage ? ", or set it up now on an online computer that hosts this organization's workspaces" : ""}. Until then secrets cannot be stored.
		</Banner>
		{#if vault.data.canManage}
			<div><Button variant="primary" size="sm" loading={vault.busy === "setup"} onclick={setUp}>Set up vault</Button></div>
		{/if}
	{:else if vault.data?.vault}
		<SettingsPanel>
			<div class="flex min-w-0 flex-col gap-[4px]">
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Fingerprint</span>
				<span class="font-mono text-(length:--text-md)/(--lh) text-fg" data-vault-fingerprint={vault.data.vault.fingerprint}>{vault.data.vault.fingerprint}</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">A computer that holds the vault logs the same fingerprint when it loads it (<span class="font-mono">vault_loaded</span>).</span>
			</div>
			{#if vault.data.canManage && vault.data.reachable}
				<div><Button variant="secondary" size="sm" loading={vault.busy === "rotate"} onclick={() => (view.rotating = true)}>Rotate vault</Button></div>
			{/if}
		</SettingsPanel>

		{#if !vault.data.reachable}
			<div data-vault-unreachable><Banner tone="amber">
				No online computer has the vault key loaded, so it cannot be shared with computers that wait for it. Bring a computer that holds it back online{vault.data.canManage ? ", or reset the vault if none can open it any more" : ""}.
				{#snippet action()}
					{#if vault.data?.canManage}<Button variant="secondary" size="sm" class="text-danger-text" loading={vault.busy === "reset"} onclick={() => (view.resetting = true)}>Reset vault</Button>{/if}
				{/snippet}
			</Banner></div>
		{/if}

		<SettingsHeading title="Computers that hold it" description="They open secrets only for the call that needs them: an agent turn, a monitor run, an app start." />
		<div class="flex flex-col gap-[6px]" data-vault-holders>
			{#each vault.data.holders as holder (holder.runnerId)}
				<SettingRow variant="list" label={holder.name} description={holderMeta(holder)}>
					{#snippet lead()}<Status variant="icon" label={holder.online ? "Online" : "Offline"} tone={holder.online ? "ok" : "neutral"} />{/snippet}
					{#snippet actions()}
						<Tag>{SCOPE[holder.scope]}</Tag>
						{#if vault.data?.canManage && holder.scope !== "official"}
							<Button variant="ghost" size="sm" class="text-danger-text" loading={vault.busy === holder.runnerId} onclick={() => (view.revoking = holder)}>Revoke</Button>
						{/if}
					{/snippet}
				</SettingRow>
			{/each}
		</div>

		{#if vault.data.canManage && vault.data.pending.length}
			<SettingsHeading title="Waiting for approval" description="Computers of this organization, or hosting its workspaces, that cannot open its secrets yet." />
			<div class="flex flex-col gap-[10px]" data-vault-pending>
				{#each vault.data.pending as candidate (candidate.runnerId)}
					<RunnerVaultApproval runner={candidate.name} hostname={candidate.hostname} fingerprint={candidate.fingerprint} online={candidate.online} busy={vault.busy === candidate.runnerId} onapprove={() => approve(candidate.runnerId, candidate.name)} />
				{/each}
			</div>
		{/if}
	{/if}
	{#if vault.error && !vault.busy}<Banner tone="red">{vault.error}</Banner>{/if}

	<!-- A65: what flows name, sealed to this vault: named secrets and the login vault. -->
	{#if names.error}<Banner tone="red">{names.error}</Banner>{/if}
	<SecretsCard secrets={names.secrets} loading={!names.loaded} canManage={!!vault.data?.canManage} form={names.secret} formError={names.secretError} busy={names.busy} onopen={(s) => names.openSecret(s)} onedit={(patch) => names.editSecret(patch)} onsave={() => void names.saveSecret()} onclose={() => names.closeSecret()} onvisibility={(id, v) => void names.setVisibility(id, v)} />
	{#if !names.loginsHidden}
		<LoginsCard logins={names.logins} loading={!names.loaded} form={names.login} formError={names.loginError} busy={names.busy} onopen={() => names.openLogin()} onedit={(patch) => names.editLogin(patch)} onadd={() => void names.addLogin()} onclose={() => names.closeLogin()} onremove={(id) => void names.removeLogin(id)} relogin={names.relogin} reloginError={names.reloginError} onrelogin={(id) => names.openRelogin(id)} oneditrelogin={(patch) => names.editRelogin(patch)} onsaverelogin={() => void names.saveRelogin()} oncloserelogin={() => names.closeRelogin()} />
	{/if}
</div>

{#if view.rotating}
	<ConfirmDialog
		title="Rotate the vault?"
		body="A computer that holds the vault makes a new key and seals every secret again for it. Computers with access get the new key; a machine that once had the old one opens nothing sealed after. Secrets saved while it runs may need saving again."
		confirmLabel="Rotate vault"
		busy={vault.busy === "rotate"}
		onconfirm={confirmRotate}
		oncancel={() => (view.rotating = false)}
	/>
{/if}

{#if view.resetting}
	<ConfirmDialog
		title="Reset the vault?"
		body={`An online computer makes a new vault key, and the computers approved for this vault get it. Nobody can open the secrets sealed to the old key, so they are deleted: ${vault.data?.sealedSecrets === 1 ? "1 secret" : `${vault.data?.sealedSecrets ?? 0} secrets`} (agent sign-ins, app and monitor secrets, bucket keys, webhooks) must be entered again.`}
		confirmLabel="Reset vault"
		tone="danger"
		busy={vault.busy === "reset"}
		onconfirm={confirmReset}
		oncancel={() => (view.resetting = false)}
	/>
{/if}

{#if view.revoking}
	<ConfirmDialog
		title={`Revoke ${view.revoking.name}'s vault access?`}
		body="It can no longer open this organization's secrets. A machine that held the key may still know it: rotate the vault afterwards if you do not trust it."
		confirmLabel="Revoke access"
		tone="danger"
		busy={vault.busy === view.revoking.runnerId}
		onconfirm={confirmRevoke}
		oncancel={() => (view.revoking = null)}
	/>
{/if}
