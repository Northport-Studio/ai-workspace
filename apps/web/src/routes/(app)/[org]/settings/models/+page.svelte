<script lang="ts">
	import { Banner, Button, Pill, Skeleton } from "@horus/shared/ui";
	import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const agents = new AgentAccountsState();

	void agents.load();

	const LOGIN_HINT = { code: "Sign in by pasting a code", device: "Sign in with a device code" };
</script>

<svelte:head><title>Models · Settings · {org?.name ?? "Horus"}</title></svelte:head>

{#if org}
	<div class="contents" data-page="settings-models">
		<h2 class="m-0 text-[18px] font-semibold leading-[normal]">Models</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">
			In Horus, agents run with each person's own account, inside containers. {org.name} holds no API keys: everyone signs in to the agents they use from their account page, and picks the model per chat.
		</p>

		{#if agents.error && !agents.loaded}
			<Banner tone="red">
				{agents.error}
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => agents.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if !agents.loaded}
			{#each { length: 3 }, i (i)}
				<div class="flex flex-col gap-[9px] rounded-[11px] border border-line bg-surface-2 px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
					<Skeleton width={i === 1 ? 80 : 120} />
					<Skeleton width={i === 1 ? 260 : 220} />
				</div>
			{/each}
		{:else}
			<ul class="m-0 flex list-none flex-col gap-[12px] p-0" data-agent-catalog>
				{#each agents.catalog as agent (agent.provider)}
					{@const account = agents.activeFor(agent.provider)}
					<li class="flex flex-wrap items-center gap-x-[14px] gap-y-[10px] rounded-[11px] border border-line bg-surface-2 px-[15px] py-[13px]">
						<div class="flex min-w-[200px] flex-1 flex-col gap-[6px]">
							<span class="text-[14px] font-medium">{agent.name}</span>
							<span class="text-[12px] text-fg-4">{LOGIN_HINT[agent.login]}</span>
							<span class="flex flex-wrap gap-[5px]">
								{#each agent.models as model (model.id)}
									<span class="rounded-[6px] bg-input px-[8px] py-[4px] font-mono text-[11.5px] text-fg-2">{model.name}</span>
								{/each}
							</span>
						</div>
						<div class="flex flex-none items-center gap-[10px]">
							{#if account}
								<Pill tone="green" class="max-w-[220px] overflow-hidden text-ellipsis">Signed in as {account.label}</Pill>
								<Button variant="ghost" size="xs" href="/account#agents">Manage</Button>
							{:else}
								<Pill>Not connected</Pill>
								<Button variant="soft" size="xs" href="/account#agents">Connect</Button>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
			<p class="m-0 text-[12px] leading-[1.5] text-fg-5">This is your own status. Teammates connect their own accounts.</p>
		{/if}
	</div>
{/if}
