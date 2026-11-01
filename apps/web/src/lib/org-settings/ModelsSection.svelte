<script lang="ts">
	/* Organization settings, Models: the default model, and the agents each person signs in to. */
	import { Banner, Button, ResourceRow, Select, SettingRow, SettingsHeading, Skeleton, Status, Tag } from "@yard/shared/ui";
	import { effortOptions, modelOptions, modelValue, pickModel, type AgentDefaults } from "#lib/state/agent-defaults.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const agents = new AgentAccountsState();

	void agents.load();

	// The agent chats and containers start with across the organization, unless a workspace or a person picks another.
	const defaults = $derived<AgentDefaults>({ defaultAgent: org?.defaultAgent ?? null, defaultModel: org?.defaultModel ?? null, defaultEffort: org?.defaultEffort ?? null });
	const modelChoices = $derived(modelOptions(agents.catalog, "No default, each person picks", defaults));
	const effortChoices = $derived(effortOptions(agents.catalog, defaults.defaultAgent));
	const defaultLabel = $derived(modelChoices.find((option) => option.value === modelValue(agents.catalog, defaults))?.label ?? "No default");
	let savingDefault = $state(false);

	async function setDefault(next: AgentDefaults) {
		savingDefault = true;
		if (await orgState.update(next)) toasts.show("Default model updated");
		else toasts.show(orgState.error ?? "Could not update the default model", "error");
		savingDefault = false;
	}

	const LOGIN_HINT = { code: "Sign in by pasting a code", device: "Sign in with a device code", none: "Add an API key" };
</script>

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-models">
		<SettingsHeading
			first
			title="Models"
			description="In Yard, agents run with each person's own account, inside containers. {org.name} holds no API keys: everyone signs in to the agents they use from their account page, can pin an account to a workspace, and picks the model per chat."
		/>

		{#if agents.error && !agents.loaded}
			<Banner tone="red">
				{agents.error}
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => agents.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !agents.loaded}
			{#each { length: 3 }, i (i)}
				<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-surface px-[17px] py-[15px]" aria-busy="true" aria-label="Loading">
					<Skeleton width={i === 1 ? 80 : 120} />
					<Skeleton width={i === 1 ? 260 : 220} />
				</div>
			{/each}
		{:else}
			<div data-default-agent>
				<SettingRow label="Default model" description="For chats and agents in every workspace. A workspace can set its own in its settings." value={orgState.isAdmin ? undefined : [defaultLabel, defaults.defaultEffort ? `${defaults.defaultEffort} effort` : ""].filter(Boolean).join(", ")}>
					{#if orgState.isAdmin}
						<div class="flex flex-wrap items-center gap-[8px]">
							<Select label="Default model" hideLabel class="w-[250px] max-w-full" value={modelValue(agents.catalog, defaults)} options={modelChoices} placeholder="No default, each person picks" disabled={savingDefault} onchange={(value) => setDefault(pickModel(agents.catalog, value, defaults.defaultEffort))} />
							{#if effortChoices.length > 0}
								<Select label="Default effort" hideLabel class="w-[150px] max-w-full" value={defaults.defaultEffort ?? ""} options={effortChoices} disabled={savingDefault} onchange={(value) => setDefault({ ...defaults, defaultEffort: value || null })} />
							{/if}
						</div>
					{/if}
				</SettingRow>
			</div>
			<ul class="m-0 flex list-none flex-col gap-[12px] p-0" data-agent-catalog>
				{#each agents.catalog as agent (agent.provider)}
					{@const account = agents.activeFor(agent.provider)}
					<li>
						<ResourceRow variant="card" label={agent.name} meta={LOGIN_HINT[agent.login]}>
							{#snippet below()}<span class="flex flex-wrap gap-[5px]">
								{#each agent.models as model (model.id)}
									<Tag>{model.name}{#if model.id === agent.defaultModel}, default{/if}</Tag>
								{/each}
							</span>{/snippet}
							{#snippet trailing()}
								{#if account}
									<Status tone="ok" label="Signed in as {account.label}" class="max-w-[220px] overflow-hidden text-ellipsis" />
									<Button variant="ghost" size="sm" href="/account#agents">Manage</Button>
								{:else}
									<Status tone="neutral" label="Not connected" />
									<Button variant="secondary" size="sm" href="/account#agents">Connect</Button>
								{/if}
							{/snippet}
						</ResourceRow>
					</li>
				{/each}
			</ul>
			<p class="m-0 text-small text-fg-muted">This is your own status. Teammates connect their own accounts.</p>
		{/if}
	</div>
{/if}
