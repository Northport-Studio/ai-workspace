---
title: The admin panel
slug: features/admin
description: Claim a Yard instance's admin panel at /admin and see what instance admins can look after there.
section: Features
order: 16
updated: 2026-10-03
covers:
  - apps/web/src/routes/(app)/admin/**
  - apps/web/src/lib/admin/**
  - apps/api/src/v1/admin.ts
  - apps/api/src/lib/admin.ts
---

The admin panel at `/admin` is for the people who run a Yard instance,
such as a self-hosted one. It is separate from organization roles: being an
organization owner does not make you an instance admin, and an instance
admin does not get into anyone's workspaces.

The panel shows counts and settings, never the contents of workspaces.
Choose **← Back to app** to leave it.

## Claim the panel

The first admin claims the panel with a code that only someone who runs the
server can read:

1. Sign in to Yard and open `/admin`.
2. Choose **Request admin access**. The API prints a line starting with
   `admin claim code for …` to its log, for example in
   `docker compose logs api`.
3. Enter it under **Code from the server's console** and choose
   **Become admin**.

The code expires after 10 minutes and allows a few tries; **Send a new
code** makes another. Claiming works only while the instance has no admin
at all. Once it has one, everyone else who opens `/admin` is told to ask the
people who run the instance.

On a local development instance, the server can be started so that the
first person becomes admin with a single **Become admin** button.

## Overview

Totals across every organization: **Organizations**, **People**,
**Runners online**, **Agent turns**, **New feedback** and **Failed
emails**.

## Organizations and people

- **Organizations** lists each organization with its counts.
- **People** lists everyone with an account, with a search. For each person
  you can **Sign out** (everywhere), **Disable** or **Enable** them, and,
  if you are the instance's owner, **Make admin** or **Remove admin**.
  Disabling someone signs them out, stops them signing in and stops their
  API keys. The last admin cannot be removed.

## Runners and hosters

**Runners** lists every runner: the official ones the instance offers to
all organizations, and each organization's own. Choose **Register official
runner** to add one; Yard shows a command with a token to run on the
machine, once. From here you can also **Update** a runner that is behind
the newest build and approve a runner that moved to another machine.

**Hosters** does the same for official hosters.

## Storage

**Storage** lists the buckets the instance offers to every organization.
Add, test, make default and remove them as described in
[storage](storage.md#buckets). A workspace stays in the bucket it was made
in until someone moves it.

## AI usage, feedback and email

- **AI usage** sums agent turns as the agents reported them: turns, tokens
  in and out, cost where the agent says it, and errors, over a period and
  grouped as you choose.
- **Feedback** lists what people sent with the
  [Feedback button](feedback.md). Mark each one seen once read and done once
  dealt with, and archive it to clear it from the inbox; **Archived** lists
  what was put away. Archived feedback is not counted as new.
- **Email** shows how the instance sends mail and the last messages it
  handled: recipient, kind and outcome, never their text. **Send me a test
  email** checks the setup.

## Audit log and system

- **Audit log** lists every change made from the panel: what, by whom and
  from where.
- **System** shows what the API runs and which settings it has (storage,
  GitHub App, direct runner domains, database migrations, the API's build).
  Values are never shown, only whether they are set.

Instance admins can also give their own personal [API key](api-keys.md)
the **Instance admin** scope to use these routes from a script.
