<script lang="ts">
	/* Account settings, License: your own license (or the one an organization pays for), and buying one. */
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { VAT_NOTE, type PlanInterval } from "@yard/shared";
	import { Banner, Button, Segmented, SettingsHeading, SettingsPanel, Status } from "@yard/shared/ui";
	import { licenseLine, MyLicenseState, priceText } from "#lib/state/billing.svelte.ts";

	const mine = new MyLicenseState();
	onMount(() => {
		void mine.load();
		// Back from Stripe's checkout: the webhook makes the license within seconds.
		if (page.url.searchParams.get("checkout") !== "done") return;
		const timer = setTimeout(() => void mine.load(), 2500);
		return () => clearTimeout(timer);
	});

	let interval = $state<PlanInterval>("month");
	const l = $derived(mine.license);
	const live = $derived(l ? l.licenses.filter((x) => x.status !== "ended") : []);
	const lasting = $derived(live.some((x) => !x.expiresAt));
	const buyable = $derived(!!l?.paymentsReady && !!l.plan?.buyable[interval]);
</script>

<div class="contents" data-page="account-license">
	<SettingsHeading
		first
		title="License"
		description="Your license lets you edit in every organization you are in, and use apps on hosted domains. Without one you can join any organization and read everything, and you edit the organizations you own and the workspaces you create."
	/>

	{#if page.url.searchParams.get("checkout") === "done" && !lasting}
		<Banner tone="info">Payment received. Your license shows here as soon as Stripe confirms it.</Banner>
	{/if}

	{#if !l}
		<SettingsPanel><p class="m-0 text-body text-fg-muted">{mine.error ?? "Loading…"}</p></SettingsPanel>
	{:else if !l.enabled}
		<Banner tone="info">This instance does not bill: you can edit wherever your role allows, without a license.</Banner>
	{:else}
		<SettingsPanel data-license-status={l.licensed ? "licensed" : "none"}>
			<div class="flex flex-col gap-3">
				<div class="flex flex-wrap items-center gap-2">
					<strong class="text-body font-semibold">{l.licensed ? "You have a license" : "No license"}</strong>
					<Status variant="plain" tone={l.licensed ? "neutral" : "warn"} label={l.licensed ? "Edits everywhere" : "Read-only where you are not the owner"} />
				</div>
				{#if live.length}
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each live as x (x.id)}
							<li class="flex flex-wrap items-center gap-x-3 gap-y-1 text-body" data-license={x.id}>
								<span class="min-w-0 flex-1">{x.free ? "Given by an admin" : x.paidBy === "org" ? `Paid by ${x.orgName ?? "an organization"}` : "Your own"}<span class="text-small text-fg-muted">{" · "}{licenseLine(x)}</span></span>
								{#if x.paidBy === "self" && !x.free}
									{#if x.cancelAtPeriodEnd}
										<Button variant="secondary" size="sm" loading={mine.busy === `license:${x.id}`} disabled={mine.busy !== null} onclick={() => mine.setEnding(x.id, false)}>Keep license</Button>
									{:else}
										<Button variant="ghost" size="sm" loading={mine.busy === `license:${x.id}`} disabled={mine.busy !== null} onclick={() => mine.setEnding(x.id, true)}>Cancel</Button>
									{/if}
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</SettingsPanel>

		{#if !lasting && l.plan}
			<SettingsHeading title="Get a license" description="One price, yours in every organization. An organization can also pay for yours: ask one of its owners.">
				{#snippet aside()}
					<Segmented
						label="Billing interval"
						items={[
							{ value: "month", label: "Monthly" },
							{ value: "year", label: "Yearly, 2 months free" },
						]}
						value={interval}
						onchange={(v) => (interval = v as PlanInterval)}
					/>
				{/snippet}
			</SettingsHeading>
			<SettingsPanel data-license-offer>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<span class="text-body"><strong class="font-semibold">{l.plan.name}</strong>, {priceText(l.plan, interval)}</span>
					<Button variant="primary" loading={mine.busy === "checkout"} disabled={!buyable || mine.busy !== null} onclick={() => mine.checkout(interval)}>{buyable ? "Continue to payment" : "Payments are not set up yet"}</Button>
				</div>
			</SettingsPanel>
			<p class="m-0 text-small text-fg-muted">{VAT_NOTE}</p>
		{/if}

		{#if mine.error}<Banner tone="red">{mine.error}</Banner>{/if}
		{#if l.hasCustomer}
			<div><Button variant="secondary" loading={mine.busy === "portal"} disabled={mine.busy !== null} onclick={() => mine.portal()}>Manage payment and invoices</Button></div>
		{/if}
	{/if}
</div>
