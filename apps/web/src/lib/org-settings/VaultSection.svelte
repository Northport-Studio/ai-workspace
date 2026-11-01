<script lang="ts">
	/*
	 * Organization settings, Vault (decision 22): the key this organization's secrets are sealed to. Only runners that
	 * hold it can open them; Yard's API stores them sealed and cannot. Admins approve and revoke runners here.
	 */
	import { Banner, Button, ConfirmDialog, RunnerVaultApproval, SettingsHeading, SettingRow, SettingsPanel, Status, Tag } from "@yard/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { type VaultHolder, VaultState } from "#lib/state/vault.svelte.ts";

	const orgState = getOrgState();
	const vault = new VaultState(() => orgState.org?.id);
	$effect(() => {
		if (orgState.org?.id) void vault.load();
	});

	const SCOPE: Record<VaultHolder["scope"], string> = { org: "Organization", personal: "Personal", official: "Official" };
	let revoking = $state<VaultHolder | null>(null);
	let rotating = $state(false);
	let resetting = $state(false);

	async function setUp() {
		if (await vault.setUp()) toasts.show("Vault set up");
		else toasts.show(vault.error ?? "Could not set up the vault", "error");
	}

	async function approve(runnerId: string, name: string) {
		if (await vault.approve(runnerId)) toasts.show(`${name} can open this organization's secrets`);
		else toasts.show(vault.error ?? "Could not approve vault access", "error");
	}

	async function confirmRotate() {
		const ok = await vault.rotate();
		rotating = false;
		if (ok) toasts.show("Vault rotated: every secret is sealed to the new key");
		else toasts.show(vault.error ?? "Could not rotate the vault", "error");
	}

	async function confirmReset() {
		const ok = await vault.reset();
		resetting = false;
		if (ok) toasts.show("Vault reset: enter the secrets that were sealed to the old one again");
		else toasts.show(vault.error ?? "Could not reset the vault", "error");
	}

	/** What a holder row says under its name: the failure first, then whether it waits or which key it has. */
	function holderMeta(holder: VaultHolder): string {
		if (holder.error) return holder.error;
		if (!holder.ready) return "Approved, waiting for a runner that holds the vault to come online";
		if (holder.online && !holder.loaded) return `Key ${holder.fingerprint ?? ""}, not loaded yet`;
		return `Key ${holder.fingerprint ?? ""}`;
	}

	async function confirmRevoke() {
		if (!revoking) return;
		const name = revoking.name;
		const ok = await vault.revoke(revoking.runnerId);
		revoking = null;
		if (ok) toasts.show(`${name} no longer has vault access`);
		else toasts.show(vault.error ?? "Could not revoke vault access", "error");
	}
</script>

<div class="flex w-full min-w-0 max-w-[640px] flex-col gap-3" data-page="settings-vault">
	<SettingsHeading
		first
		title="Vault"
		description="Secrets you store (agent sign-ins and API keys, app and monitor secrets, database URLs, bucket keys, webhooks) are sealed in your browser to this key. Only runners that hold the vault can open them; Yard's servers store them sealed and cannot."
	/>

	{#if vault.data?.legacySecrets}
		<div data-vault-legacy={vault.data.legacySecrets}><Banner tone="info">
			{vault.data.legacySecrets === 1 ? "1 secret" : `${vault.data.legacySecrets} secrets`} stored before the vault {vault.data.legacySecrets === 1 ? "is" : "are"} still kept by Yard's servers. {vault.data.vault ? "They are sealed into the vault as soon as a runner that holds it is online." : "Connect a runner: it sets up the vault, and they are sealed into it."}
		</Banner></div>
	{/if}

	{#if vault.data && !vault.data.vault}
		<Banner tone="info">
			No vault yet. It is made by the first organization runner that connects{vault.data.canManage ? ", or set it up now on an online runner that hosts this organization's workspaces" : ""}. Until then secrets cannot be stored.
		</Banner>
		{#if vault.data.canManage}
			<div><Button variant="primary" size="sm" loading={vault.busy === "setup"} onclick={setUp}>Set up vault</Button></div>
		{/if}
	{:else if vault.data?.vault}
		<SettingsPanel>
			<div class="flex min-w-0 flex-col gap-[4px]">
				<span class="text-small text-fg-muted">Fingerprint</span>
				<span class="font-mono text-body text-fg" data-vault-fingerprint={vault.data.vault.fingerprint}>{vault.data.vault.fingerprint}</span>
				<span class="text-small text-fg-muted">A runner that holds the vault logs the same fingerprint when it loads it (<span class="font-mono">vault_loaded</span>).</span>
			</div>
			{#if vault.data.canManage && vault.data.reachable}
				<div><Button variant="secondary" size="sm" loading={vault.busy === "rotate"} onclick={() => (rotating = true)}>Rotate vault</Button></div>
			{/if}
		</SettingsPanel>

		{#if !vault.data.reachable}
			<div data-vault-unreachable><Banner tone="amber">
				No online runner has the vault key loaded, so it cannot be shared with runners that wait for it. Bring a runner that holds it back online{vault.data.canManage ? ", or reset the vault if none can open it any more" : ""}.
				{#snippet action()}
					{#if vault.data?.canManage}<Button variant="secondary" size="sm" class="text-danger-text" loading={vault.busy === "reset"} onclick={() => (resetting = true)}>Reset vault</Button>{/if}
				{/snippet}
			</Banner></div>
		{/if}

		<SettingsHeading title="Runners that hold it" description="They open secrets only for the call that needs them: an agent turn, a monitor run, an app start." />
		<div class="flex flex-col gap-[6px]" data-vault-holders>
			{#each vault.data.holders as holder (holder.runnerId)}
				<SettingRow variant="list" label={holder.name} description={holderMeta(holder)}>
					{#snippet lead()}<Status variant="icon" label={holder.online ? "Online" : "Offline"} tone={holder.online ? "ok" : "neutral"} />{/snippet}
					{#snippet actions()}
						<Tag>{SCOPE[holder.scope]}</Tag>
						{#if vault.data?.canManage && holder.scope !== "official"}
							<Button variant="ghost" size="sm" class="text-danger-text" loading={vault.busy === holder.runnerId} onclick={() => (revoking = holder)}>Revoke</Button>
						{/if}
					{/snippet}
				</SettingRow>
			{/each}
		</div>

		{#if vault.data.canManage && vault.data.pending.length}
			<SettingsHeading title="Waiting for approval" description="Runners of this organization, or hosting its workspaces, that cannot open its secrets yet." />
			<div class="flex flex-col gap-[10px]" data-vault-pending>
				{#each vault.data.pending as candidate (candidate.runnerId)}
					<RunnerVaultApproval runner={candidate.name} hostname={candidate.hostname} fingerprint={candidate.fingerprint} online={candidate.online} busy={vault.busy === candidate.runnerId} onapprove={() => approve(candidate.runnerId, candidate.name)} />
				{/each}
			</div>
		{/if}
	{/if}
	{#if vault.error && !vault.busy}<Banner tone="red">{vault.error}</Banner>{/if}
</div>

{#if rotating}
	<ConfirmDialog
		title="Rotate the vault?"
		body="A runner that holds the vault makes a new key and seals every secret again for it. Runners with access get the new key; a machine that once had the old one opens nothing sealed after. Secrets saved while it runs may need saving again."
		confirmLabel="Rotate vault"
		busy={vault.busy === "rotate"}
		onconfirm={confirmRotate}
		oncancel={() => (rotating = false)}
	/>
{/if}

{#if resetting}
	<ConfirmDialog
		title="Reset the vault?"
		body={`An online runner makes a new vault key, and the runners approved for this vault get it. Nobody can open the secrets sealed to the old key, so they are deleted: ${vault.data?.sealedSecrets === 1 ? "1 secret" : `${vault.data?.sealedSecrets ?? 0} secrets`} (agent sign-ins, app and monitor secrets, bucket keys, webhooks) must be entered again.`}
		confirmLabel="Reset vault"
		tone="danger"
		busy={vault.busy === "reset"}
		onconfirm={confirmReset}
		oncancel={() => (resetting = false)}
	/>
{/if}

{#if revoking}
	<ConfirmDialog
		title={`Revoke ${revoking.name}'s vault access?`}
		body="It can no longer open this organization's secrets. A machine that held the key may still know it: rotate the vault afterwards if you do not trust it."
		confirmLabel="Revoke access"
		tone="danger"
		busy={vault.busy === revoking.runnerId}
		onconfirm={confirmRevoke}
		oncancel={() => (revoking = null)}
	/>
{/if}
