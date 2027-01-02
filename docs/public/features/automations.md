---
title: Automations — flows, checks and heartbeats
slug: features/automations
description: Build a flow of steps that runs on a schedule, a webhook, a ping or a button; test it, have Claude draft it, watch its health checks and heartbeats, and show them on a status page.
section: How-to
group: Run a project
order: 30
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/*/*/automations/**
  - apps/web/src/routes/(app)/*/**/automations/integrations/**
  - apps/web/src/lib/automations/**
  - apps/api/src/v1/automations.ts
  - apps/api/src/v1/automation-drafts.ts
  - apps/api/src/lib/automations/**
  - apps/runner/src/automations/**
---

# Automations

An **automation** is a flow of steps that runs on one of the project's machines: a check that the site is up every five minutes, a release script when a tag is pushed, an agent that triages new files. Open **Automations** from the rail, or go to `/<org>/<project>/automations`. Under `all` you see every project's automations.

The page has three tabs: **Automations** (the list), **Health** (checks and heartbeats) and **Status** (status pages and incidents).

## The list

Each row shows the automation, its **Trigger**, its **Last run** and its **Health**. **Paused** ones are marked, and so is a **Draft** that was never turned on: it has **Review** and **Turn on**. When something is in an automation's way, the line under its name says what: a problem in its `flow.yaml`, a secret that has no value yet, or how its last run failed. A row marked **Old** has not moved to the new engine yet and runs the old way until then.

While an agent makes or changes an automation, a row above the list says so, with whose turn it is, and opens its item. The same row shows on the Prototypes page.

Right-click a row to run it, turn it on or off, edit it, open the item it was made in, copy its link or delete it.

Select a row and the inspector opens beside the list (in a sheet on a phone). It shows the **Triggers**, the **Next run**, the machine it **Runs on**, the **Owner**, the times of the last runs, and its **Steps**. From there:

- **Run now** starts it. If it has inputs, it asks for them first.
- **Test run** runs it once with notify steps posting only to you.
- **Pause** and **Resume** stop and restart its triggers.
- **Edit** opens the flow editor.
- **Show in Files** opens its file: an automation is a `.flow` file in the project's `.yard/automations` folder, so it has a history like any other file.
- **Move…** moves it to another machine (**Runs on**).

## Make one

Press **New automation** (`/<org>/<project>/automations/new`) to start from a blank flow, or describe it in the box at the top of the list: "Every morning at 9, check the site is up and post in #shed if it is not", then **Draft the flow**. An empty **Draft** is in the list at once, and the agent's chat opens beside it: you see what it is doing, and you can answer it or ask for changes there. **Overview** and **Chat** switch between the automation and its chat. **Turn on** waits until the draft has steps. You can also ask any agent for an automation, in any chat: it makes the draft the same way. A draft never runs, not even with **Run now**, until you press **Turn on**. If it needs secrets, **Turn on** asks for their values first. A flow with a problem in it cannot be turned on until it is fixed.

When an agent changes an automation, its edits show on the automation as changed files with their diff. **Keep changes** saves them as the next version.

## The flow editor

The editor (`/<org>/<project>/automations/<automation>/edit`) has the automation's **Title** and **Description**, its **Triggers**, its **Inputs** and its **Steps**. **Create** (for a new one) or **Save** writes a new version. **Test run** runs the saved flow, so save first.

### Triggers

**Add trigger** offers:

- **Manual**: only when someone presses **Run now**.
- **Schedule**: **Every** few minutes, hours or days, or a cron line.
- **Webhook**: a URL that starts it. Its URL is shown on the automation once it is saved.
- **Ping (heartbeat)**: your own job calls a URL when it finishes; Yard tells you when a ping is late. See [heartbeats](#heartbeats).
- **Event**: something that happens in Yard.
- **Tag pushed**: a tag on one of the project's repositories.
- **Files added**: new files in a **Folder**.

Two more switches sit with the triggers. **Button** puts a "Run …" command in `⌘K` on every page. **Agents may run it as a tool** lets agents start it themselves.

### Inputs

**Add input** asks the person (or agent) who runs it for a value, as text or one of some **Choices**. Mark one **Required** to make it compulsory. With no inputs, **Run now** asks for nothing.

### Steps

**Add step** offers:

| Step | What it does |
| --- | --- |
| **Script** | Runs a command or a file under `scripts/`. **Secrets** are given as environment variables. |
| **Agent** | An agent works on a **Prompt**, with the **Tools** you allow. |
| **HTTP request** | One request (**Method**, **URL**) with its checks. |
| **Browser** | Loads a page in a headless browser. |
| **Check** | Compares two values. |
| **Branch** | Goes on only while a condition holds. |
| **Approval** | Waits for one of the **Approvers** to approve. |
| **Wait** | Waits for a person outside Yard, such as a two-factor code. |
| **Notify** | Posts a **Message** **To** channels or people. |
| **Automation** | Runs another automation. |
| **Health** | Turns the steps before it into a health status: up, slow (**Degraded over (ms)**) or down. |

Each step has **When it runs**: **Only if** an earlier step's value **Is** something, or always, even after a step before it failed. A **Timeout (seconds)** stops a step that takes too long.

## Runs

Every run has its own page (`…/automations/<automation>/runs/<run>`): the trigger, the machine, when it started, and each step with **Passed**, **Passed, degraded**, **Failed**, **Skipped**, **Timed out** or **Not reached**, and its output. A step that waits for you has **Approve**. **Stop** ends a run. Automation runs also show in [Runs](runs.md).

While a test run goes, a banner on the automation shows the step it is on, how long it has taken and who started it, with **Stop**.

## Health {#health}

**Health** lists the project's checks and heartbeats. The summary at the top says **All checks are up**, **Something is slow** or **Something is down**.

### Health checks

Any automation with a **Health** step is a health check: its row shows whether it is up, slow or down, and **Alerting** when it is. To add one, put a **Health** step at the end of a flow, or import a curl command or an OpenAPI file. **Run** checks it now; **Pause** stops it.

### Heartbeats {#heartbeats}

An automation with a **Ping (heartbeat)** trigger is a heartbeat. **Copy ping URL** and have your job call it when it finishes. The row says **On time**, **Running long**, **Missed** or **Waiting for a ping**.

## Status pages and incidents

**Status** lists the project's status pages and its incidents. A status page is made of components, each one a health check or heartbeat. **Report incident** opens one with its **Title**, **Impact** and a **First update**; **Publish now** puts it on the public page. Failing health checks can open an incident on their own. The whole flow is in [status pages](status-pages.md).

## Integrations

**Automations → Integrations** (`/<org>/automations/integrations`) lists what agents built for your automations to call: small tools kept in a project's `.yard/integrations` folder. **Build integration…** asks for a project, a title and what it should do, and an agent builds it in a chat of that project. Each row shows the prompt it came from, its version and its tests, with **Run tests** and **Ask to change**.

## On a phone

On a phone the list takes the full screen and the inspector opens as a sheet from the bottom, with the same buttons: run, test, pause and resume an automation and follow its runs. See [Yard on your phone](../install/phone.md).
