<script lang="ts">
	/* Organization settings, Billing: the plan, what it costs and changing it. */
	import { page } from "$app/state";
	import { euros, isFree, limitsFit, limitText, LIMIT_KEYS, planLabel, priceCents, VAT_NOTE, type PlanId, type PlanInterval } from "@yard/shared";
	import { Banner, Button, PlanPicker, Segmented, SettingsHeading, SettingsPanel, Status } from "@yard/shared/ui";
	import { changeKind, planChoices, planOf, shortDate } from "#lib/state/billing.svelte.ts";
	import { ROLE_LABEL } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { orgSettingsUrl } from "./tabs.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const bill = orgState.billing;
	const b = $derived(bill.billing);
	const plan = $derived(b?.terms ?? null);
	const paying = $derived(b?.status === "active" || b?.status === "past_due");

	let interval = $state<PlanInterval>("month");
	let chosen = $state<PlanId | null>(null);
	// Start on the interval the org pays by, and on the smallest plan that fits when it is over its seats.
	$effect(() => {
		if (!b) return;
		if (b.interval) interval = b.interval;
		chosen ??= b.overSeats ? b.fits : b.plan;
	});

	const choices = $derived(b ? planChoices(b, interval) : []);
	const target = $derived(b && chosen ? planOf(b, chosen) : null);
	const targetFree = $derived(!!target && isFree(target));
	const unchanged = $derived(!!b && !!target && chosen === b.plan && b.terms.version === target.version && (targetFree || b.interval === interval));
	const when = $derived(b && chosen ? changeKind(b, chosen, interval) : "now");
	const buyable = $derived(!target || targetFree || (!!b?.paymentsReady && !!b.plans.find((p) => p.id === target.id)?.buyable[interval]));
	const actionLabel = $derived(!target || (!paying && !targetFree) ? "Continue to payment" : when === "now" ? "Upgrade now" : b?.renewsAt ? `Change on ${shortDate(b.renewsAt)}` : "Change at the end of the period");
	/** The plan's own limits, side by side with its current terms (grandfathered orgs). */
	const comparison = $derived(b?.currentTerms ? LIMIT_KEYS.map((key) => ({ key, mine: limitText(key, b.limits[key]), current: limitText(key, b.currentTerms!.limits[key]) })) : []);
	const priceOf = (t: { monthlyCents: number; yearlyCents: number }) => (isFree(t) ? "free" : `${euros(priceCents(t, b?.interval ?? "month"))}/${b?.interval ?? "month"}`);

	const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
	const nextCharge = $derived(b?.nextChargeCents != null && b.renewsAt ? `${euros(b.nextChargeCents)} on ${date.format(new Date(b.renewsAt))}` : "None");
	const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

	// Back from Stripe's checkout: the webhook sets the plan within seconds.
	$effect(() => {
		if (page.url.searchParams.get("checkout") !== "done" || !org) return;
		const id = org.id;
		const timer = setTimeout(() => void bill.load(id), 2500);
		return () => clearTimeout(timer);
	});

	async function apply() {
		if (!org || !chosen || !target) return;
		const label = planLabel(target, interval);
		const ok = targetFree || paying ? await bill.changePlan(org.id, chosen, interval) : await bill.checkout(org.id, chosen, interval);
		if (!ok || !(targetFree || paying)) return;
		const pending = bill.billing?.pending;
		toasts.show(pending ? `${org.name} changes to ${pending.name} on ${shortDate(pending.at)}` : `${org.name} is on ${label} now`);
	}
</script>

{#if org}
	<div class="flex w-full max-w-[720px] flex-col gap-3" data-page="settings-billing">
		<SettingsHeading
			first
			title="Billing"
			description="One price for the whole team, never per seat. Every plan has every feature; it only sets how many people can edit and whether people who only read can join. Your own runners, agents and monitors are never counted."
		/>

		{#if page.url.searchParams.get("checkout") === "done" && !paying}
			<Banner tone="info">Payment received. The plan changes here as soon as Stripe confirms it.</Banner>
		{/if}

		{#if !b || !plan}
			<SettingsPanel><p class="m-0 text-body text-fg-muted">Loading the plan…</p></SettingsPanel>
		{:else}
			<SettingsPanel data-billing-summary>
				<dl class="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[160px_1fr]">
					<dt class="text-body text-fg-muted">Current plan</dt>
					<dd class="m-0 flex flex-wrap items-center gap-2 text-body" data-billing-plan={b.plan}>
						<span><strong class="font-semibold">{plan.name}</strong>{isFree(plan) ? ", free forever" : `, ${euros(b.interval === "year" ? plan.yearlyCents : plan.monthlyCents)} a ${b.interval ?? "month"}`}</span>
						{#if b.grandfathered}<Status variant="plain" tone="neutral" label="Earlier terms" />{/if}
						{#if b.status === "past_due"}<Status variant="plain" tone="warn" label="Payment failed, Stripe retries" />{/if}
						{#if !b.enabled}<span class="text-small text-fg-muted">This instance does not bill: nothing is limited.</span>{/if}
					</dd>

					<dt class="text-body text-fg-muted">People who can edit</dt>
					<dd class="m-0 flex flex-col gap-2 text-body" data-billing-seats>
						<span class="flex flex-wrap items-center gap-2">
							<span>{b.seats.used} of {b.seats.included ?? "unlimited"} included</span>
							{#if b.overSeats && !limitsFit(b.limits, b.seats.used)}<Status variant="plain" tone="danger" label="Over the limit" />{:else if b.enabled && b.seats.included !== null && b.seats.used >= b.seats.included}<Status variant="plain" tone="neutral" label="Full" />{/if}
						</span>
						<ul class="m-0 flex list-none flex-col gap-1 p-0 text-small text-fg-muted" data-billing-editors>
							{#each b.editors as editor (editor.userId)}
								<li>
									<span class="text-fg">{editor.name}</span>, {ROLE_LABEL[editor.role].toLowerCase()}{#if b.overSeats && !limitsFit(b.limits, b.seats.used)}{editor.userId === b.keeper?.userId ? ", full access" : ", read-only"}{/if}
								</li>
							{/each}
						</ul>
					</dd>

					<dt class="text-body text-fg-muted">Viewers (free)</dt>
					<dd class="m-0 flex flex-wrap items-center gap-2 text-body" data-billing-viewers>
						{#if b.viewers.length === 0}
							{b.enabled && !b.limits.viewers ? `None. ${plan.name} has no viewers; they are free on every team plan.` : "None. Viewers read everything and never count."}
						{:else}
							<span>{b.viewers.map((v) => v.name).join(", ")}</span>
							{#if b.enabled && !b.limits.viewers}<Status variant="plain" tone="danger" label="{plan.name} has no viewers" />{/if}
						{/if}
					</dd>

					<dt class="text-body text-fg-muted">Pending invites</dt>
					<dd class="m-0 text-body">{b.pendingInvites === 0 ? "None" : b.pendingInvites}. Invites take no seat until they are accepted.</dd>

					<dt class="text-body text-fg-muted">Next charge</dt>
					<dd class="m-0 text-body" data-billing-next>{nextCharge}</dd>
				</dl>
			</SettingsPanel>

			{#if b.pending}
				<Banner tone="info">
					<span data-billing-pending>Changes to {b.pending.name} on {shortDate(b.pending.at)}. Until then {plan.name} stays as it is, and nothing is deleted.</span>
					{#snippet action()}
						{#if b.canManage}<Button variant="secondary" size="sm" loading={bill.busy === "pending"} disabled={bill.busy !== null} onclick={() => org && bill.cancelPending(org.id)}>Keep {plan.name}</Button>{/if}
					{/snippet}
				</Banner>
			{/if}

			{#if b.grandfathered && b.currentTerms}
				<SettingsPanel data-billing-grandfathered>
					<div class="flex flex-col gap-3">
						<p class="m-0 text-body">
							You're on the earlier terms of {plan.name} ({priceOf(plan)}, {limitText("editorSeats", b.limits.editorSeats)}). You keep them, with every limit that got better since. The current {plan.name} is {priceOf(b.currentTerms)}.
						</p>
						<table class="w-full border-collapse text-body">
							<thead>
								<tr class="text-left text-small text-fg-muted"><th class="py-1 pr-4 font-normal"></th><th class="py-1 pr-4 font-normal">Your terms</th><th class="py-1 font-normal">Current terms</th></tr>
							</thead>
							<tbody>
								<tr class="border-t border-border"><td class="py-1 pr-4 text-fg-muted">Price</td><td class="py-1 pr-4">{priceOf(plan)}</td><td class="py-1">{priceOf(b.currentTerms)}</td></tr>
								{#each comparison as row (row.key)}
									<tr class="border-t border-border"><td class="py-1 pr-4 text-fg-muted">{row.key === "editorSeats" ? "People who can edit" : "Viewers"}</td><td class="py-1 pr-4">{row.mine}</td><td class="py-1">{row.current}</td></tr>
								{/each}
							</tbody>
						</table>
						{#if b.canManage}
							<div><Button variant="secondary" loading={bill.busy === "terms"} disabled={bill.busy !== null} onclick={() => org && bill.currentTerms(org.id)}>Switch to current terms</Button></div>
						{/if}
					</div>
				</SettingsPanel>
			{/if}

			{#if b.enabled && b.canManage}
				<SettingsHeading title="Change plan" description="An upgrade applies at once, and Stripe charges the difference for the rest of the period. A smaller plan starts when the period you paid for ends, and you can undo it until then.">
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
				<PlanPicker plans={choices} value={chosen} label="Plan" disabled={bill.busy !== null} onchange={(id) => (chosen = id as PlanId)} />
				<p class="m-0 text-small text-fg-muted">{VAT_NOTE} Your own runners, agents and monitors are never counted. Hosted runners are not offered yet; they will be billed separately when they are.</p>
				{#if !b.paymentsReady}<Banner tone="info"><span data-billing-payments-off>Payments are not set up on this instance yet: paid plans cannot be bought here for now. The free plan works as usual.</span></Banner>{/if}
				{#if bill.error}<Banner tone="red">{bill.error}</Banner>{/if}
				<div class="flex flex-wrap items-center gap-2">
					<Button variant="primary" size="lg" loading={bill.busy === "checkout" || bill.busy === "plan"} disabled={unchanged || !target || !buyable || !limitsFit(target.limits, b.seats.used, b.viewers.length) || bill.busy !== null} onclick={apply}>{buyable ? actionLabel : "Payments are not set up yet"}</Button>
					{#if b.overSeats}
						<Button variant="secondary" size="lg" href={orgSettingsUrl(page.url.href, "members")}>{b.limits.viewers ? "Make people viewers instead" : "Remove people instead"}</Button>
					{/if}
					{#if b.hasCustomer}
						<Button variant="secondary" size="lg" loading={bill.busy === "portal"} disabled={bill.busy !== null} onclick={() => org && bill.portal(org.id)}>Manage payment and invoices</Button>
					{/if}
				</div>
			{:else if b.enabled}
				<p class="m-0 text-small text-fg-muted" data-billing-readonly>
					Only owners change the plan{b.keeper ? `; ${b.keeper.name} is one` : ""}.{b.overSeats && !limitsFit(b.limits, b.seats.used) ? ` ${people(b.seats.used)} can edit and ${plan.name} includes ${b.seats.included}, so until a plan fits only ${b.keeper?.name ?? "the owner"} can change things.` : b.overSeats ? ` ${plan.name} has no viewers, so until a plan fits no one can be invited.` : ""}
				</p>
			{/if}
		{/if}
	</div>
{/if}
