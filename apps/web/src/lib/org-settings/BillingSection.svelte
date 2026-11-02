<script lang="ts">
	/* Organization settings, Billing: who can edit, the licenses the org pays for, and Enterprise. */
	import { page } from "$app/state";
	import { money, priceCents, VAT_NOTE, type PlanInterval } from "@yard/shared";
	import { Banner, Button, Segmented, SettingsHeading, SettingsPanel, Status } from "@yard/shared/ui";
	import { enterprisePlanOf, licenseLine, licensePlanOf, longDate, priceText } from "#lib/state/billing.svelte.ts";
	import { ROLE_LABEL } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const bill = orgState.billing;
	const b = $derived(bill.billing);

	let interval = $state<PlanInterval>("month");
	$effect(() => {
		if (b?.enterprise?.interval) interval = b.enterprise.interval;
	});

	const licensePlan = $derived(b ? licensePlanOf(b.plans) : null);
	const enterprisePlan = $derived(b ? enterprisePlanOf(b.plans) : null);
	const canPayLicense = $derived(!!b?.paymentsReady && !!licensePlan?.buyable[interval]);
	const canBuyEnterprise = $derived(!!b?.paymentsReady && !!enterprisePlan?.buyable[interval]);
	const editors = $derived(b?.people.length ?? 0);
	const enterpriseSeats = $derived(enterprisePlan ? Math.max(enterprisePlan.limits.minSeats, editors) : 0);
	const unlicensed = $derived(b ? b.people.filter((p) => !p.licensed) : []);
	const viaText = (p: NonNullable<typeof b>["people"][number]): string =>
		p.role === "owner" && !p.via ? "Owner, edits for free" : p.free ? "Free license, given by an admin" : p.via === "own" ? "Own license" : p.via === "org" ? "License paid by an organization" : p.via === "enterprise" ? "Enterprise" : "Read-only: needs a license";

	// Back from Stripe's checkout: the webhook makes the license within seconds.
	$effect(() => {
		if (page.url.searchParams.get("checkout") !== "done" || !org) return;
		const id = org.id;
		const timer = setTimeout(() => void bill.load(id), 2500);
		return () => clearTimeout(timer);
	});

	async function cancelEnterprise() {
		if (!org || !(await bill.cancelEnterprise(org.id))) return;
		const ends = bill.billing?.enterprise?.endsAt;
		toasts.show(ends ? `Enterprise ends on ${longDate(ends)}` : "Enterprise is cancelled");
	}
</script>

{#if org}
	<div class="flex w-full max-w-[720px] flex-col gap-3" data-page="settings-billing">
		<SettingsHeading
			first
			title="Billing"
			description="Anyone can join and read for free. Editing needs a license, which belongs to the person and counts in every organization they are in. Owners, and whoever created a workspace, edit it without one. Your own runners, agents and monitors are never counted."
		>
			{#snippet aside()}
				{#if b?.enabled && b.canManage}
					<Segmented
						label="Billing interval"
						items={[
							{ value: "month", label: "Monthly" },
							{ value: "year", label: "Yearly, 2 months free" },
						]}
						value={interval}
						onchange={(v) => (interval = v as PlanInterval)}
					/>
				{/if}
			{/snippet}
		</SettingsHeading>

		{#if page.url.searchParams.get("checkout") === "done"}
			<Banner tone="info">Payment received. It shows here as soon as Stripe confirms it.</Banner>
		{/if}

		{#if !b}
			<SettingsPanel><p class="m-0 text-body text-fg-muted">Loading…</p></SettingsPanel>
		{:else}
			{#if !b.enabled}
				<Banner tone="info">This instance does not bill: everyone who can edit, edits, and nothing is limited.</Banner>
			{/if}
			{#if b.legacy}
				<Banner tone="info">
					<span data-billing-legacy>{org.name} is on {b.legacy.plan}, a plan from before licenses. It and the licenses it gave its people hold until {b.legacy.renewsAt ? longDate(b.legacy.renewsAt) : "it renews"}, then end: pay for licenses below, or take Enterprise.</span>
				</Banner>
			{/if}

			<SettingsPanel data-billing-people>
				<div class="flex flex-col gap-3">
					<div class="flex flex-wrap items-baseline justify-between gap-2">
						<h3 class="m-0 text-body font-semibold">People who can edit</h3>
						{#if b.enabled}<span class="text-small text-fg-muted">{b.people.length - unlicensed.length} of {b.people.length} licensed{b.pendingInvites ? ` · ${b.pendingInvites} pending ${b.pendingInvites === 1 ? "invite" : "invites"}` : ""}</span>{/if}
					</div>
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each b.people as person (person.userId)}
							<li class="flex flex-wrap items-center gap-x-3 gap-y-1 text-body" data-billing-person={person.userId} data-licensed={person.licensed}>
								<span class="min-w-0 flex-1"><span class="text-fg">{person.name}</span><span class="text-small text-fg-muted">, {ROLE_LABEL[person.role].toLowerCase()}</span></span>
								{#if b.enabled}
									<Status variant="plain" tone={person.licensed ? "neutral" : "warn"} label={viaText(person)} />
									{#if !person.licensed && b.canManage && licensePlan}
										<Button variant="secondary" size="sm" loading={bill.busy === `pay:${person.userId}`} disabled={!canPayLicense || bill.busy !== null} onclick={() => org && bill.payLicense(org.id, person.userId, interval)}>Pay for license, {priceText(licensePlan, interval)}</Button>
									{/if}
								{/if}
							</li>
						{/each}
					</ul>
					<p class="m-0 text-small text-fg-muted">Viewers read everything and never need a license. A license you pay for stays the person's own: it counts in every organization they are in, until you stop paying for it.</p>
				</div>
			</SettingsPanel>

			{#if b.licenses.length}
				<SettingsPanel data-billing-licenses>
					<div class="flex flex-col gap-3">
						<h3 class="m-0 text-body font-semibold">Licenses {org.name} pays for</h3>
						<ul class="m-0 flex list-none flex-col gap-2 p-0">
							{#each b.licenses as l (l.id)}
								<li class="flex flex-wrap items-center gap-x-3 gap-y-1 text-body" data-billing-license={l.id}>
									<span class="min-w-0 flex-1"><span class="text-fg">{l.name}</span><span class="text-small text-fg-muted">{" · "}{licenseLine(l)}</span></span>
									{#if b.canManage && l.status !== "ended"}
										{#if l.cancelAtPeriodEnd}
											<Button variant="secondary" size="sm" loading={bill.busy === `license:${l.id}`} disabled={bill.busy !== null} onclick={() => org && bill.setLicenseEnding(org.id, l.id, false)}>Keep paying</Button>
										{:else}
											<Button variant="ghost" size="sm" loading={bill.busy === `license:${l.id}`} disabled={bill.busy !== null} onclick={() => org && bill.setLicenseEnding(org.id, l.id, true)}>Stop paying</Button>
										{/if}
									{/if}
								</li>
							{/each}
						</ul>
					</div>
				</SettingsPanel>
			{/if}

			{#if b.enterprise}
				{@const e = b.enterprise}
				<SettingsPanel data-billing-enterprise>
					<dl class="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[160px_1fr]">
						<dt class="text-body text-fg-muted">Plan</dt>
						<dd class="m-0 flex flex-wrap items-center gap-2 text-body">
							<span><strong class="font-semibold">{e.terms.name}</strong>, {money(priceCents(e.terms, e.interval ?? "month"), e.terms.currency)} per seat a {e.interval ?? "month"}</span>
							{#if e.grandfathered}<Status variant="plain" tone="neutral" label="Earlier terms" />{/if}
							{#if e.status === "past_due"}<Status variant="plain" tone="warn" label="Payment failed, Stripe retries" />{/if}
						</dd>
						<dt class="text-body text-fg-muted">Seats</dt>
						<dd class="m-0 text-body" data-billing-seats>{e.seats}: every member who can edit, at least {e.minSeats}</dd>
						<dt class="text-body text-fg-muted">Next charge</dt>
						<dd class="m-0 text-body" data-billing-next>{e.nextChargeCents != null && e.renewsAt ? `${money(e.nextChargeCents, e.terms.currency)} on ${longDate(e.renewsAt)}` : "None"}</dd>
					</dl>
				</SettingsPanel>
				{#if e.endsAt}
					<Banner tone="info">
						<span data-billing-pending>Enterprise ends on {longDate(e.endsAt)}. Until then everyone here keeps editing; after it, people need a license of their own.</span>
						{#snippet action()}
							{#if b.canManage}<Button variant="secondary" size="sm" loading={bill.busy === "keep"} disabled={bill.busy !== null} onclick={() => org && bill.keepEnterprise(org.id)}>Keep Enterprise</Button>{/if}
						{/snippet}
					</Banner>
				{/if}
				{#if e.grandfathered && e.currentTerms}
					<SettingsPanel data-billing-grandfathered>
						<div class="flex flex-col gap-3">
							<p class="m-0 text-body">
								You're on earlier terms of Enterprise ({priceText(e.terms, e.interval ?? "month")} per seat, from {e.minSeats} seats). You keep them. The current Enterprise is {priceText(e.currentTerms, e.interval ?? "month")} per seat, from {e.currentTerms.limits.minSeats} seats.
							</p>
							{#if b.canManage}<div><Button variant="secondary" loading={bill.busy === "terms"} disabled={bill.busy !== null} onclick={() => org && bill.currentTerms(org.id)}>Switch to current terms</Button></div>{/if}
						</div>
					</SettingsPanel>
				{/if}
				{#if b.canManage && !e.endsAt}
					<div><Button variant="ghost" loading={bill.busy === "cancel"} disabled={bill.busy !== null} onclick={cancelEnterprise}>Cancel Enterprise</Button></div>
				{/if}
			{:else if b.enabled && enterprisePlan}
				<SettingsPanel data-billing-enterprise-offer>
					<div class="flex flex-col gap-3">
						<h3 class="m-0 text-body font-semibold">Enterprise: a license for everyone here</h3>
						<p class="m-0 text-body">
							{priceText(enterprisePlan, interval)} per seat instead of {licensePlan ? priceText(licensePlan, interval) : "a license each"}, from {enterprisePlan.limits.minSeats} seats. It licenses every member of {org.name} who can edit, here only: people outside it, and their other organizations, are not covered.
						</p>
						<p class="m-0 text-small text-fg-muted">
							{editors} {editors === 1 ? "person" : "people"} can edit now, so {enterpriseSeats} seats: {money(priceCents(enterprisePlan, interval) * enterpriseSeats, enterprisePlan.currency)} a {interval}. Seats follow your members, prorated.
						</p>
						{#if b.canManage}
							<div><Button variant="primary" loading={bill.busy === "enterprise"} disabled={!canBuyEnterprise || bill.busy !== null} onclick={() => org && bill.checkoutEnterprise(org.id, interval)}>{canBuyEnterprise ? "Continue to payment" : "Payments are not set up yet"}</Button></div>
						{:else}
							<p class="m-0 text-small text-fg-muted" data-billing-readonly>Only owners buy licenses and Enterprise.</p>
						{/if}
					</div>
				</SettingsPanel>
			{/if}

			{#if b.enabled}
				<p class="m-0 text-small text-fg-muted">{VAT_NOTE} Apps on a hosted domain are for people with a license.</p>
				{#if !b.paymentsReady}<Banner tone="info"><span data-billing-payments-off>Payments are not set up on this instance yet: licenses cannot be bought here for now.</span></Banner>{/if}
				{#if bill.error}<Banner tone="red">{bill.error}</Banner>{/if}
				{#if b.canManage && b.hasCustomer}
					<div><Button variant="secondary" loading={bill.busy === "portal"} disabled={bill.busy !== null} onclick={() => org && bill.portal(org.id)}>Manage payment and invoices</Button></div>
				{/if}
			{/if}
		{/if}
	</div>
{/if}
