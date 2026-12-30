<script lang="ts">
	/* Org → Billing (O27): NotConfigured, PlanCards, RunMinutesMeter, BackupAddon and Invoices. Stateless: the system is `./billing.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, Segmented, Skeleton, Switch } from "@yard/shared/ui";
	import RunMinutesMeter from "./RunMinutesMeter.svelte";
	import { type BillingSystem, money, periodName } from "./billing.svelte.ts";

	interface Props {
		system: BillingSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);

	const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
</script>

<div class="p-settings" data-org-section="billing">
	{#if system.error}
		<Alert tone="danger" title="Billing did not load">{system.error}</Alert>
	{:else if !system.pricing || (system.isAdmin && !system.billing)}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={260} /></div></div></section>
	{:else}
		{@const billing = system.billing}
		{#if billing && !billing.configured}
			<Alert tone="info" title="Billing is not set up on this server" data-billing-not-configured>Every organization here is on the {billing.plan === "beta" ? "Beta" : billing.plan} plan. Plans and add-ons can be bought once the server has a billing provider.</Alert>
		{/if}

		<section class="p-setgroup" aria-labelledby="bl-plans">
			<div class="p-setgroup-head">
				<h2 id="bl-plans">Plans</h2>
				<span class="p-ml-auto"><Segmented size="sm" label="Billed" value={system.interval} items={[{ value: "month", label: "Monthly" }, { value: "year", label: "Yearly" }]} onchange={(v) => (system.interval = v as "month" | "year")} /></span>
			</div>
			<div class="bl-plans" data-plan-cards>
				{#each system.pricing.plans as plan (plan.id)}
					{@const current = billing?.plan === plan.id}
					{@const cents = system.interval === "year" ? plan.yearlyCents : plan.monthlyCents}
					<div class={["bl-plan", current && "is-current"]} data-plan={plan.id}>
						<div class="bl-plan-head"><span class="p-setting-label">{plan.name}</span>{#if current}<Badge tone="accent">Current</Badge>{/if}</div>
						<div class="bl-price">{money(cents)}{#if cents !== null}<span class="p-c3"> / month</span>{/if}</div>
						<ul class="bl-features">
							{#each plan.features as f (f)}<li>{f}</li>{/each}
						</ul>
						{#if !current}
							<Button size="sm" full disabled={!system.configured || !system.isAdmin} loading={system.busy === `plan:${plan.id}`} onclick={() => system.choose(plan.id)}>{system.configured ? `Choose ${plan.name}` : "Not available here"}</Button>
						{/if}
					</div>
				{/each}
			</div>
		</section>

		{#if billing}
			<section class="p-setgroup" aria-labelledby="bl-minutes">
				<div class="p-setgroup-head"><h2 id="bl-minutes">Run minutes</h2><span class="p-c3">Reset on the 1st</span></div>
				<RunMinutesMeter periods={system.minutes.periods.length ? system.minutes.periods : [billing.usage]} history={2} />
			</section>

			<section class="p-setgroup" aria-labelledby="bl-backup" data-backup-addon>
				<div class="p-setgroup-head"><h2 id="bl-backup">Yard Cloud backup</h2><span class="p-c3">{money(system.pricing.backup.centsPer100Gb)} per 100 GB a month · kept {system.pricing.backup.retentionDays} days</span></div>
				<div class="p-setgroup-body">
					<div class={["p-setting", !system.configured && "is-disabled"]}>
						<div class="p-setting-text">
							<span class="p-setting-label">{billing.backup.status === "active" ? `On · ${billing.backup.sizeGb} GB` : "Off"}</span>
							<div class="p-setting-desc">{system.configured ? "A copy of every project off your machines" : "Not available on this server"}</div>
						</div>
						<div class="p-setting-ctl"><Switch label="Yard Cloud backup" checked={billing.backup.status === "active"} disabled={!system.configured || system.busy === "backup"} onchange={(on) => void system.setBackup(on)} /></div>
					</div>
				</div>
			</section>

			<section class="p-setgroup" aria-labelledby="bl-invoices" data-invoices>
				<div class="p-setgroup-head">
					<h2 id="bl-invoices">Invoices</h2>
					{#if system.configured}<span class="p-ml-auto"><Button size="sm" icon="external-link" loading={system.busy === "portal"} onclick={system.portal}>Payment details</Button></span>{/if}
				</div>
				<div class="p-setgroup-body">
					{#each billing.invoices as inv (inv.id)}
						<div class="p-setting">
							<div class="p-setting-text"><span class="p-setting-label">{date(inv.date)}</span><div class="p-setting-desc">{inv.status}</div></div>
							<div class="p-setting-ctl">{money(inv.amountCents)}{#if inv.url}<Button size="sm" variant="ghost" href={inv.url} external>Open</Button>{/if}</div>
						</div>
					{:else}
						<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No invoices</span><div class="p-setting-desc">{system.configured ? `Nothing billed before ${periodName(billing.usage.period)}` : "Nothing is billed on this server"}</div></div></div>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.bl-plans {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 10px;
	}
	.bl-plan {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border-radius: var(--r-3);
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--raised);
	}
	.bl-plan.is-current {
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.bl-plan-head {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.bl-price {
		font-size: var(--text-lg);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.bl-features {
		display: flex;
		flex-direction: column;
		gap: 3px;
		margin: 0;
		padding: 0 0 0 16px;
		flex: 1;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
</style>
