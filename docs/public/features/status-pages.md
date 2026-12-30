---
title: Status pages and incidents
slug: features/status-pages
description: A public status page built from a project's health checks and heartbeats, with incidents, maintenance, email subscribers, drafted updates and postmortems.
section: How-to
group: Connect and configure
order: 21
updated: 2026-12-30
covers:
  - apps/api/src/lib/status/*.ts
  - apps/api/src/v1/status-pages.ts
  - apps/api/src/v1/incidents.ts
  - apps/api/src/v1/status-public.ts
  - packages/shared/src/contract/status.ts
  - packages/shared/src/status/*.ts
  - packages/shared/ui/status/*.svelte
  - apps/web/src/routes/(status)/**
  - apps/web/src/lib/status/**
  - apps/web/src/lib/incidents/**
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/automations/status/**
---

A status page tells the people who use your service whether it works. In
Yard it belongs to a project and is made of **components**, each built from
that project's health checks and heartbeats: [automations](automations.md)
with a `health` block, and older flows and cron monitors. The page shows each
component's state now, 90 days of history, open incidents and scheduled
maintenance. Anyone can read a published page without signing in.

## Set up a page

Open **Automations** in a project and pick the **Status** tab
(`/<org>/<project>/automations/status`). Type a title under **Status pages**
and press **New page**. A new page is a draft. The editor next to the list
has:

- The page's overall health and message, its **Public page** address, the
  **Published** switch (off: only your team sees it) and **Email
  subscriptions**.
- **Components**: add one by name (**Add component**), pick the checks it is
  made of (**Pick checks**), reorder or remove it. **Add health checks** adds
  every health check no component shows yet, grouped by the component its
  health block names.
- **Maintenance**: **Schedule** a window with a title, what happens, start,
  end and the components it affects (none: the whole page).
- **Subscribers**: who subscribed and whether they confirmed.
- **Incidents**: the page's incidents, and **Report incident**.

**Delete** in the header removes the page.

## The public address

A page lives at `<API address>/status/<slug>`, for example
`https://api.example.com/status/northport`. This is its one canonical
address: subscriber emails, the Atom feed and the badge all link to it. The
page is plain HTML rendered by the API, so it reads without JavaScript, in
light and dark (following the visitor's system setting). The web app shows
the same pages at `/status/<slug>` from the same public data.

Next to the page:

| Address | What it is |
| --- | --- |
| `/status/<slug>/history` | Past incidents and maintenance |
| `/status/<slug>/incidents/<id>` | One incident with every update and, once published, its postmortem |
| `/v1/status/<slug>/summary.json` | A small JSON summary to poll: overall state, components, open incidents, next maintenance |
| `/v1/status/<slug>/feed.atom` | An Atom feed of incidents |
| `/v1/status/<slug>/badge.svg` | A badge with the overall state, for a README |

An unpublished page answers 404 everywhere, exactly like a page that does
not exist. The confirm and unsubscribe links in emails already sent keep
working.

## What a visitor sees, and what they never see

A component's state comes from its monitors:

- A **flow**: its newest finished run. Passed is operational; failed, timed
  out or errored is down; inconclusive (the computer could not tell) or no run
  is no data. A last run older than about twice the flow's schedule counts as
  no data too.
- A **cron monitor**: healthy is operational; late, failed or stuck is down;
  new or paused is no data.
- An **automation with a health block**: what its health block said on the
  last run. Up is operational, slow (degraded) makes the component degraded,
  down is down; a paused automation or one that has not run is no data. A
  health block can name its component; **Add health checks** groups the
  checks by that name.
- Some monitors down and others up makes the component **degraded**; all of
  them down makes it **down**. Maintenance in progress shows
  **maintenance**.

Under the overall state the page says what is wrong by component name ("API
is down.", "Search is slow."), and nothing when everything is up.

The 90-day bars show each day from the checks that ran that day. Runs are
kept as long as the project's run retention (30 days unless you change
it), so older days show "No data".

Public answers carry the component's name and nothing else about its
monitors: no URLs, step results, environment values, flow or cron names or
ids. Draft incidents never appear, and a postmortem appears only once
someone publishes it.

## Incidents

Under **Incidents** on the Status tab, **Report incident** asks for a title,
a first update, an impact and the components it **Affects**. With **Publish
now** on, the incident is on the page at once and subscribers are emailed;
off, it is a draft only your team sees until you turn on **On the public
page**.

Open an incident to see its timeline. Each update sets the incident's status
(investigating, identified, monitoring, resolved); **Post update** adds it.
**Draft update** asks your agent for the next public update from the health
checks' states. The draft waits for you: **Accept** posts it, **Edit**
changes it first, **Discard** drops it.

**Auto-incidents.** A page's auto-incident setting is off, draft (the
default) or publish. When a monitor of one of its components starts
alerting, the page gets one incident. Another monitor of the same page
failing within 30 minutes joins that incident instead of opening a second
one. Its title and updates name only components. When every monitor of the
incident has recovered, Yard proposes resolving it; a person confirms.

## Maintenance

Schedule a window with a start, an end and the components it affects. While
it runs, those components show "maintenance". Subscribers get one email when
it starts and one when it ends.

## Email subscribers

With subscriptions turned on, visitors can subscribe from the page. They get
a confirmation email first and nothing else until they confirm. Confirmed
subscribers get an email for every update of a published incident and for
the start and end of maintenance. Every email has an unsubscribe link and a
one-click `List-Unsubscribe` header. Subscribing is rate limited per address
and per page.

## Postmortems

Under an incident's timeline, **Postmortem** has a field each for
**Summary**, **Impact**, **Root cause**, **Contributing factors**,
**Resolution** and **Lessons**, plus **Action items** with an owner, a due
date and **Done**. **Save** keeps it private; **Publish** puts it on the
incident's public page, and **Unpublish** takes it back.

An agent can draft a brief or a postmortem too (the `drafts` routes of an
incident in the API reference). It uses your own agent account:

1. Yard collects the evidence from the incident's time range: runs and
   failed steps (status, code, error and assertion results; never response
   bodies), cron pings and executions, alerts and the incident's updates.
   Secrets are masked on your computer, including every secret value of the
   project's monitor environments, before anything is stored or sent.
2. The agent answers with observations and hypotheses, each citing evidence.
   A claim without a valid citation is dropped (the draft says how many).
3. You read the draft next to its evidence and apply the fields you choose to
   the postmortem. Nothing reaches the postmortem before that, and the
   postmortem stays unpublished until you publish it.

The postmortem can be copied as Markdown with the incident's timeline.

## Who can do what

Everyone who can see the project can read its pages, incidents and
subscribers; editors create and change them. The routes are in the API
reference under `status`.
