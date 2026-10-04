<script lang="ts">
	import { Banner, Button, CardRow, Pill, Select, SettingRow, SettingsHeading, Skeleton } from "@yard/shared/ui";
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
	const modelChoices = $derived(modelOptions(agents.catalog, "No default · each person picks", defaults));
	const effortChoices = $derived(effortOptions(agents.catalog, defaults.defaultAgent));
	const defaultLabel = $derived(modelChoices.find((option) => option.value === modelValue(agents.catalog, defaults))?.label ?? "No default");
	let savingDefault = $state(false);

	async function setDefault(next: AgentDefaults) {
		savingDefault = true;
		if (await orgState.update(next)) toasts.show("Default model updated");
		else toasts.show(orgState.error ?? "Could not update the default model", "error");
		savingDefault = false;
	}

	const LOGIN_HINT = { code: "Sign in by pasting a code", device: "Sign in with a device code" };
</script>

<svelte:head><title>Models · Settings · {org?.name ?? "Yard"}</title></svelte:head>

{#if org}
	<div class="contents" data-page="settings-models">
		<SettingsHeading
			first
			title="Models"
			description="In Yard, agents run with each person's own account, inside containers. {org.name} holds no API keys: everyone signs in to the agents they use from their account page, can pin an account to a workspace, and picks the model per chat."
		/>

		{#if agents.error && !agents.loaded}
			<Banner tone="red">
				{agents.error}
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => agents.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !agents.loaded}
			{#each { length: 3 }, i (i)}
				<div class="flex flex-col gap-[9px] rounded-[12px] border border-line bg-surface-2 px-[17px] py-[15px]" aria-busy="true" aria-label="Loading">
					<Skeleton width={i === 1 ? 80 : 120} />
					<Skeleton width={i === 1 ? 260 : 220} />
				</div>
			{/each}
		{:else}
			<div data-default-agent>
				<SettingRow label="Default model" description="For chats and agents in every workspace. A workspace can set its own in its settings." value={orgState.isAdmin ? undefined : [defaultLabel, defaults.defaultEffort ? `${defaults.defaultEffort} effort` : ""].filter(Boolean).join(" · ")}>
					{#if orgState.isAdmin}
						<div class="flex flex-wrap items-center gap-[8px]">
							<Select label="Default model" hideLabel class="w-[250px] max-w-full" value={modelValue(agents.catalog, defaults)} options={modelChoices} placeholder="No default · each person picks" disabled={savingDefault} onchange={(value) => setDefault(pickModel(agents.catalog, value, defaults.defaultEffort))} />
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
						<CardRow title={agent.name} description={LOGIN_HINT[agent.login]}>
							<span class="flex flex-wrap gap-[5px]">
								{#each agent.models as model (model.id)}
									<span class="rounded-[6px] bg-input px-[8px] py-[4px] font-mono text-[11.5px] text-fg-2">{model.name}{#if model.id === agent.defaultModel}<span class="text-fg-4"> · default</span>{/if}</span>
								{/each}
							</span>
							{#snippet trailing()}
								{#if account}
									<Pill tone="green" class="max-w-[220px] overflow-hidden text-ellipsis">Signed in as {account.label}</Pill>
									<Button variant="ghost" size="xs" href="/account#agents">Manage</Button>
								{:else}
									<Pill>Not connected</Pill>
									<Button variant="soft" size="xs" href="/account#agents">Connect</Button>
								{/if}
							{/snippet}
						</CardRow>
					</li>
				{/each}
			</ul>
			<p class="m-0 text-[12px] leading-[1.5] text-fg-5">This is your own status. Teammates connect their own accounts.</p>
		{/if}
	</div>
{/if}
