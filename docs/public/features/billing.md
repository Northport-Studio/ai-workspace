---
title: Plans and billing
slug: features/billing
description: One flat price per organization, every feature on every plan, viewers free on every team plan, what you bought stays yours when a plan changes, and what happens when a team grows past its plan.
section: How-to
group: Work together
order: 21
updated: 2026-10-13
covers:
  - packages/shared/src/plans.ts
  - packages/shared/src/contract/plans.ts
  - apps/api/src/lib/plans.ts
  - apps/api/src/lib/plan-admin.ts
  - apps/api/src/v1/plans.ts
  - apps/api/src/v1/admin-plans.ts
  - apps/web/src/routes/(app)/admin/plans/**
  - apps/web/src/lib/docs/demos/PlansDemo.svelte
  - packages/shared/src/sizing.ts
  - apps/api/src/lib/billing.ts
  - apps/api/src/v1/billing.ts
  - apps/web/src/lib/state/billing.svelte.ts
  - apps/web/src/lib/org-settings/BillingSection.svelte
  - apps/web/src/routes/pricing/**
---

Yard runs on your own servers, so one person is free forever, with every
feature. A team pays one flat price for the whole organization, never per
seat, and people who only read are free on every team plan. See the prices on
[Pricing](/pricing).

## Plans

```demo plans
```

This is the list this instance sells, read live from the API
(`GET /v1/plans`), with the date it last changed. Yearly is usually ten
times monthly: two months free. Prices include VAT where it applies. Every
plan has every feature. A plan sets only two things: how many people can
edit, and whether people who only read can join. Workspaces, projects,
agents, monitors and the runners you bring are never counted or limited.
Yard does not offer hosted runners yet; when it does, they will be billed
separately, outside these plans.

Instance admins manage the plans in **Admin → Plans**: create one, change
its prices and limits, order, hide or archive it, and pick the default
plan every new organization starts on (and every ended subscription falls
back to). The default plan is always free.

## When a plan changes

A change of price or limits is a new *version* of the plan; the version an
organization bought never changes under it.

- **Your price stays.** An organization on an earlier version keeps paying
  what it bought, until its owner chooses otherwise.
- **Better limits come at once.** If the new version allows more (more
  people who can edit, viewers), every organization on the plan gets that
  straight away, at its old price.
- **Worse limits never reach you.** If the new version allows less, an
  organization keeps what it had. Settings → Billing then says it is on the
  earlier terms, shows them side by side with the current ones, and offers
  **Switch to current terms**.
- Switching to the current terms, or changing to any other plan, ends this:
  the organization gets exactly that version's limits and price.

The same holds for the free plan.

## Seats

Only people who can edit take a seat: owners, admins and members.
**Viewers** read everything (workspaces, boards, monitors, status pages)
and get alerts, but cannot change anything, run flows or start agents.
They are free and unlimited on every team plan. Solo is for one person and
has no viewers. Pending invites take no seat until they are accepted.

- On a team plan, inviting a viewer always works.
- On Solo, inviting a viewer, accepting a viewer invite, or making someone
  a viewer is refused with the plan that fits: "Upgrade to Team 2
  (€9.99/month) to invite people who only read".
- Inviting an editor, accepting an editor invite, or making a viewer an
  editor when the plan is full is refused with the plan that fits: "Upgrade
  to Team 2 (€9.99/month) to invite more people". Owners get there in one
  click.
- On a team plan, making an editor a viewer frees their seat at once.

See [Sharing and roles](sharing-and-roles.md) for what each role can do.

## Settings → Billing

Every member sees the current plan, how many people can edit out of how
many the plan includes, the viewers (listed apart, free), pending invites
and the next charge. Owners also:

- **Change plan**: monthly or yearly. The first plan goes through Stripe's
  checkout. After that, an **upgrade** (nothing gets less, and something
  gets more, or it costs no less) applies at once and Stripe charges the
  difference for the rest of the period. Anything else is a **downgrade**:
  it starts when the period you paid for ends, and until then the
  organization keeps everything it has. Billing shows "Changes to Team 2 on
  3 Dec" with **Keep Team 5** to undo it. Going to the free plan works the
  same way: the subscription runs to the end of the period, then ends.
  Moving to a plan with fewer seats than people who edit now is refused
  with how many to remove or make viewers first. If people joined between
  a downgrade being scheduled and it taking effect, the organization is
  over its seats then (below): nobody is removed.
- **Manage payment and invoices**: Stripe's customer portal, for the card,
  the billing address and VAT number, and past invoices.

A subscription keeps the price it was bought at until its owner changes
plan. While payments are not set up on an instance (no Stripe key), the
plans are listed with "Payments are not set up yet" instead of a buy
button, and the free plan works as usual.

## Over the limit

An organization with more people who can edit than its plan includes is
*over seats*: an organization from before billing, a cancelled
subscription, one Stripe ended after failed payments, or a downgrade that
took effect while more people had joined. So is an organization on a plan
without viewers that still has some, from a team plan that ended:
they keep reading, and the last three points below apply.

- Nobody is removed and nothing is deleted.
- The owner (the oldest one, if there are several) keeps full access.
  Everyone else who holds a seat can view but not change anything or run
  agents; the API answers `402 plan_required`.
- Invites are refused until a plan fits.
- A strip under the top bar of every page of the organization says why.
  Owners get **Choose a plan** and **Make people viewers** (on a plan
  without viewers, **Remove people**).
- Monitors keep running and alerting: an outage is never hidden because of
  billing.

It ends the moment a plan that fits is active, or enough people are
removed or, on a team plan, made viewers. The owner gets one email when it starts.

While a payment fails and Stripe retries, everyone keeps full access.

## Self-hosted Yard

Billing is on unless the API runs with `BILLING=0`: every organization is
limited by its plan, even before Stripe is set up, and paid plans then show
"Payments are not set up yet" instead of a buy button. With `BILLING=0`
nothing is limited, and viewers are still read-only, which is a role, not
billing. To take payments, also set `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`, with Stripe Tax on, and point a Stripe webhook at
`<api>/v1/webhooks/stripe` for `checkout.session.completed`,
`customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted`, `subscription_schedule.released` and
`invoice.payment_failed`.

Yard never creates Stripe products or prices. For each paid plan version,
create a monthly and a yearly recurring price in EUR in Stripe's dashboard,
at the version's amounts, and paste their ids into Admin → Plans. With a
Stripe key set, Yard checks each id (it exists, is active, in EUR, bills
every month or year as pasted, at the right amount) and refuses one that
does not match, saying what differs. A paid version without price ids
saves and shows as "not buyable yet". Stripe prices cannot change, so a new
price always means new Stripe prices in a new version.

Instances that set `STRIPE_PRICE_<PLAN>_<INTERVAL>` before plans were data
have those ids copied into the first version of each plan once, when the
API starts; after that the variables are not read.
