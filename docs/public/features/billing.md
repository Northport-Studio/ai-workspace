---
title: Plans and billing
slug: features/billing
description: One flat price per organization, every feature on every plan, viewers always free, and what happens when a team grows past its plan.
section: How-to
group: Work together
order: 21
updated: 2026-10-10
covers:
  - packages/shared/src/plans.ts
  - packages/shared/src/sizing.ts
  - apps/api/src/lib/billing.ts
  - apps/api/src/v1/billing.ts
  - apps/web/src/lib/state/billing.svelte.ts
  - apps/web/src/routes/(app)/*/settings/billing/**
  - apps/web/src/routes/pricing/**
---

Yard runs on your own servers, so one person is free forever, with every
feature. A team pays one flat price for the whole organization, never per
seat, and people who only read are always free. See the prices on
[Pricing](/pricing).

## Plans

| Plan | People who can edit | Monthly | Yearly |
| --- | --- | --- | --- |
| **Solo** | 1 | free forever | free forever |
| **Team 5** | up to 5 | €9.99 | €99.90 |
| **Team 10** | up to 10 | €24.99 | €249.90 |
| **Business** | 11 and more | €49.99 | €499.90 |

Yearly is ten times monthly: two months free. Prices include VAT where it
applies. Every plan has every feature: monitors, workspaces, agents and
the runners you bring are never limited. Hosting on Yard's runners is a
separate service.

## Seats

Only people who can edit take a seat: owners, admins and members.
**Viewers** read everything (workspaces, boards, monitors, status pages)
and get alerts, but cannot change anything, run flows or start agents.
They are free and unlimited on every plan, Solo included. Pending invites
take no seat until they are accepted.

- Inviting a viewer always works.
- Inviting an editor, accepting an editor invite, or making a viewer an
  editor when the plan is full is refused with the plan that fits: "Upgrade
  to Team 5 (€9.99/month) to invite more people". Owners get there in one
  click.
- Making an editor a viewer frees their seat at once.

See [Sharing and roles](sharing-and-roles.md) for what each role can do.

## Settings → Billing

Every member sees the current plan, how many people can edit out of how
many the plan includes, the viewers (listed apart, free), pending invites
and the next charge. Owners also:

- **Change plan**: monthly or yearly. The first plan goes through Stripe's
  checkout; after that a change applies at once, and Stripe charges or
  credits the difference for the rest of the period, both ways. Moving to a
  plan with fewer seats than people who edit is refused with how many to
  remove or make viewers first. Choosing Solo ends the subscription.
- **Manage payment and invoices**: Stripe's customer portal, for the card,
  the billing address and VAT number, and past invoices.

A subscription keeps the price it was bought at until its owner changes
plan.

## Over the limit

An organization with more people who can edit than its plan includes is
*over seats*: an organization from before billing, a cancelled
subscription, or one Stripe ended after failed payments.

- Nobody is removed and nothing is deleted.
- The owner (the oldest one, if there are several) keeps full access.
  Everyone else who holds a seat can view but not change anything or run
  agents; the API answers `402 plan_required`.
- Invites are refused until a plan fits.
- A strip under the top bar of every page of the organization says why.
  Owners get **Choose a plan** and **Make people viewers**.
- Monitors keep running and alerting: an outage is never hidden because of
  billing.

It ends the moment a plan that fits is active, or enough people are
removed or made viewers. The owner gets one email when it starts.

While a payment fails and Stripe retries, everyone keeps full access.

## Self-hosted Yard

Billing is off unless the API runs with `BILLING=1`: nothing is limited,
and viewers are still read-only, which is a role, not billing. To bill,
also set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, one Stripe price per
plan and interval (`STRIPE_PRICE_TEAM5_MONTH`, `STRIPE_PRICE_TEAM5_YEAR`,
`STRIPE_PRICE_TEAM10_MONTH`, `STRIPE_PRICE_TEAM10_YEAR`,
`STRIPE_PRICE_BUSINESS_MONTH`, `STRIPE_PRICE_BUSINESS_YEAR`) with Stripe Tax
on, and point a Stripe webhook at `<api>/v1/webhooks/stripe` for
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted` and
`invoice.payment_failed`.
