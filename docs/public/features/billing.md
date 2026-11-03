---
title: Licenses and billing
slug: features/billing
description: Join any organization and read for free, edit what you own, and edit everywhere else with a per-person license that you or an organization pays for, or with Enterprise for a whole organization.
section: How-to
group: Work together
order: 21
updated: 2026-11-02
covers:
  - packages/shared/src/plans.ts
  - packages/shared/src/contract/plans.ts
  - apps/api/src/lib/plans.ts
  - apps/api/src/v1/plans.ts
  - apps/web/src/lib/docs/demos/PlansDemo.svelte
  - packages/shared/src/sizing.ts
  - apps/api/src/lib/billing.ts
  - apps/api/src/lib/licenses.ts
  - apps/web/src/lib/account/LicenseTab.svelte
  - apps/api/src/v1/billing.ts
  - apps/web/src/lib/state/billing.svelte.ts
  - apps/web/src/lib/org-settings/BillingSection.svelte
  - apps/web/src/routes/pricing/**
  - apps/web/src/routes/(app)/admin/users/**
---

Yard runs on your own servers. Anyone can join any organization and read
everything in it for free, and you always edit what you own. A **license**
is per person, not per organization: with one you edit in every
organization you are a member of. See the prices on [Pricing](/pricing).

## Plans

```demo plans
```

This is the list this instance sells, read live from the API
(`GET /v1/plans`), with the date it last changed. Prices are per seat.
Yearly is usually ten times monthly: two months free. Prices include VAT
where it applies.

- **Free**: join any organization and read everything you have access to.
  You edit the organizations you own and the workspaces you create.
- **License** ($19.99 a month): yours, in every organization you are in.
  You pay for it yourself, or an organization pays for it.
- **Enterprise** ($14.99 a seat a month, from 10 seats): licenses every
  member of one organization, there only.

Every feature comes with every plan. Workspaces, projects, agents,
monitors and the runners you bring are never counted or limited. Yard does
not offer hosted runners yet; when they are, they will be billed
separately.

## Who can edit

Without a license you are read-only, except:

- **Owners** edit their own organization.
- **Whoever created a workspace** edits that workspace.

Everyone else who could edit by role (admins and members) needs a license
that counts there: their own, one an organization pays for, or the
organization's Enterprise. Without one they see everything read-only, and a
change answers `402 plan_required`. **Viewer** is still a role: a viewer
reads, licensed or not. Invites are never limited by billing: anyone can be
invited, with any role.

**Hosted domains** (apps and previews on the public edge, `.yrd.sh`) are
for licensed people only, owners included.

Monitors keep running and alerting whoever is licensed: an outage is never
hidden because of billing.

See [Sharing and roles](sharing-and-roles.md) for what each role can do.

## Your license

**Account → License** shows whether you have a license and where it comes
from ("Your own", "Paid by Acme"), with the date it renews or ends.

- **Get a license**: pick monthly or yearly and **Continue to payment**,
  through Stripe's checkout. It shows here as soon as Stripe confirms it.
- **Cancel** ends your own license at the end of the period you paid for;
  **Keep license** undoes that until then.
- **Manage payment and invoices** opens Stripe's customer portal.

A license an organization pays for works in your other organizations too.
Only that organization's owners can stop paying for it.

A license an instance admin gave you shows as "Given by an admin". It is
free and counts like any other; there is nothing to cancel, and it ends
when an admin takes it back or on the date it shows.

## Free licenses

Instance admins can give anyone a license for free, without Stripe: under
**Admin → People**, **Give license** next to the person, then how long it
holds (no end, 1 month, 3 months or 1 year). The row then shows "Free
license" (with its end date), and the organization's **Settings → Billing**
shows "Free license, given by an admin" for that member. **Change license** sets another end date or
**Take back license** ends it at once; a license the person or an
organization pays for stays. Someone who already pays for a lasting
license does not need one. Giving and taking back are in the audit log.

## Settings → Billing

Every member sees who can edit, who is read-only for want of a license,
the licenses the organization pays for, and Enterprise. Owners also:

- **Pay for license** next to a member: Stripe's checkout, then the
  license is theirs, in every organization, for as long as the
  organization pays. **Stop paying** ends it at the end of the paid
  period; **Keep paying** undoes that until then.
- **Enterprise**: monthly or yearly (**Continue to payment**), billed per member who can edit,
  at least the plan's minimum (10). When members join or leave, the seat
  count follows, prorated. Enterprise licenses the organization's own
  members only; people from outside it (shared a single workspace) still
  need their own license. **Cancel Enterprise** ends it at the end of the
  period; **Keep Enterprise** undoes that until then.
- **Manage payment and invoices**: Stripe's customer portal.

When Enterprise's price or minimum changes, an organization on it keeps the terms it bought; Settings → Billing then
offers **Switch to current terms**.

While payments are not set up on an instance (no Stripe key), the plans
are listed with "Payments are not set up yet" instead of a buy button.

## From the team plans

Before licenses, organizations paid one flat price for a seat plan (Team
2, 5, 10, Business). Those plans are archived. An organization still on
one keeps it until the subscription renews: each person who could edit
there holds a license paid by the organization until then. At renewal the
subscription ends, and the owner pays for licenses or starts Enterprise.

While a payment fails and Stripe retries, everyone keeps full access.
