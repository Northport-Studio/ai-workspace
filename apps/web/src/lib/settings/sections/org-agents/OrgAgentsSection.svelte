<script lang="ts">
	/* Org → Agents (O14): the default, and who has which agent account. Stateless: the system is `./org-agents.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Icon, Meter, Select, Skeleton } from "@yard/shared/ui";
	import type { OrgAgentsSystem, RosterEntry } from "./org-agents.svelte.ts";

	interface Props {
		system: OrgAgentsSystem;
	}

	let { system }: Props = $props();

	const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
	const money = (cents: number) => usd.format(cents / 100);
	const spend = (a: RosterEntry) => (a.monthlyCapCents === null ? { text: `${money(a.monthSpentCents)} this month`, value: null } : { text: `${money(a.monthSpentCents)} of ${money(a.monthlyCapCents)}`, value: a.monthlyCapCents ? Math.min(1, a.monthSpentCents / a.monthlyCapCents) : 1 });

	onMount(system.mount);
</script>

<div class="p-settings" data-org-section="agents">
	{#if system.error}
		<Alert tone="danger" title="Agents did not load">{system.error}</Alert>
	{:else if !system.loaded}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={240} /></div></div></section>
	{:else}
		<section class="p-setgroup" aria-labelledby="oa-default">
			<div class="p-setgroup-head"><h2 id="oa-default">Default</h2><span class="p-c3">A project or a chat can pick another</span></div>
			<div class="p-setgroup-body">
				<div class={["p-setting", !system.isAdmin && "is-disabled"]} data-default-agent>
					<div class="p-setting-text"><span class="p-setting-label">Agent and model</span><div class="p-setting-desc">{system.isAdmin ? "What new chats and runs start with" : "Only admins change the default"}</div></div>
					<div class="p-setting-ctl">
						<Select size="sm" label="Default model" hideLabel value={system.modelValue} options={system.modelChoices} disabled={!system.isAdmin || system.saving} onchange={system.pickModel} />
						{#if system.effortChoices.length}
							<Select size="sm" label="Default effort" hideLabel value={system.form.draft.defaultEffort ?? ""} options={system.effortChoices} disabled={!system.isAdmin || system.saving} onchange={system.pickEffort} />
						{/if}
					</div>
				</div>
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="oa-roster">
			<div class="p-setgroup-head"><h2 id="oa-roster">Accounts</h2><span class="p-c3">Agents run with each person's own account; the org holds no keys</span></div>
			<div class="p-setgroup-body" data-agent-roster>
				{#if system.accounts.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">Nobody has connected an agent yet</span><div class="p-setting-desc">Each person adds theirs on this page, under For you</div></div></div>
				{/if}
				{#each system.groups as group (group.provider)}
					{#each group.accounts as account (account.id)}
						{@const s = spend(account)}
						<div class="p-setting" data-roster-account={account.label}>
							<div class="p-setting-text oa-row">
								<span class="p-avatar agent" aria-hidden="true"><Icon name="bot" class="p-i" /></span>
								<span class="p-machine-name">
									<span class="oa-name">
										{group.name} · {account.label}
										{#if account.isDefault}<Badge tone="accent">Default</Badge>{/if}
										{#if account.overCap}<Badge tone="danger">Over cap</Badge>{/if}
										{#if account.status !== "active"}<Badge tone="warning">{account.status === "pending" ? "Not signed in" : "Signed out"}</Badge>{/if}
									</span>
									<span class="p-c3">{account.owner.name}{#if account.projects.length} · pinned to {account.projects.map((p) => p.name).join(", ")}{/if}</span>
								</span>
							</div>
							<div class="p-setting-ctl oa-meter"><Meter label={`${account.label} spend this month`} value={s.value} text={s.text} /></div>
						</div>
					{/each}
				{/each}
			</div>
		</section>

		{#if system.presets.length}
			<section class="p-setgroup" aria-labelledby="oa-presets">
				<div class="p-setgroup-head"><h2 id="oa-presets">Crew presets</h2><span class="p-c3">Set per project</span></div>
				<div class="p-setgroup-body">
					{#each system.presets as preset, i (i)}
						{@const desc = `${system.agentName(preset.provider)}${preset.model ? ` · ${preset.model}` : ""}`}
						<div class="p-setting">
							<div class="p-setting-text"><span class="p-setting-label">{preset.name}</span>{#if desc !== preset.name}<div class="p-setting-desc">{desc}</div>{/if}</div>
							<div class="p-setting-ctl"><span class="p-c3">{preset.projects.map((p) => p.name).join(", ")}</span></div>
						</div>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.oa-row {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 10px;
	}
	.oa-row {
		min-width: 0;
	}
	.oa-row .p-machine-name {
		min-width: 0;
	}
	.oa-name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.oa-meter {
		min-width: 200px;
	}
</style>
