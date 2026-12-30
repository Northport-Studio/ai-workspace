---
title: "Example: the Pulse mod"
slug: mods/examples/pulse
description: A whole mod to copy into a project's .yard/mods, with a script step, an ai step with a schema, a kept value, a call, its own kind, OAuth setup and an item tab drawn with stats, SVG, canvas and a component.
section: How-to
group: Examples and tips
order: 38
updated: 2026-12-30
covers:
  - docs/public/mods/examples/pulse/**
  - apps/api/src/lib/mods/steps.ts
  - apps/api/src/lib/mods/project-mods.ts
  - packages/shared/src/view/schema.ts
---

# Example: the Pulse mod

Pulse takes a team's pulse from a batch of notes. A script counts the notes, the agent names the mood, Pulse keeps the result, and a tab on an item's page shows the last check. It is small, but it uses most of what a mod can do, so it is a good folder to copy and change.

Its files are in Yard's repository, in `docs/public/mods/examples/pulse/`:

| File | What it does |
| --- | --- |
| `mod.json` | The mod: its kind `pulse.check`, a kept value `last`, its needs, an OAuth service, three actions, the view and a component of its own. |
| `actions/count.yaml` | `pulse.count` runs `scripts/count.ts` on the project's computer and returns what it printed. |
| `actions/measure.yaml` | `pulse.measure` calls `pulse.count`, asks the agent for the mood (an `ai` step with a schema), keeps it, and records a `pulse.check`. It writes, so a person approves it. |
| `actions/last.yaml` | `pulse.last` reads the kept value back. |
| `scripts/count.ts` | Reads `{ notes }` as JSON on stdin and prints the counts as JSON. |
| `setup.yaml` | A note, a secret (`ACME_CLIENT_ID`) and a test step, the way a mod that signs in to a service would ask for them. |
| `views/dashboard.yaml` | The item tab: a mood card, four stat boxes, an SVG bar chart, a canvas line, a form and a table of checks. |
| `ui/mood-card.json` | `moodCard`, a component the view uses like a built-in one. |

## Try it in a project {#try-it}

1. Copy the folder to `.yard/mods/pulse/` in one of the project's repositories and commit it. Yard reads `.yard/mods` again when an agent's turn ends, on a commit or a pull, and when you run `yard mod reload`. See [A project's own mods](../config-files.md#project-mods).
2. Open **Mods**. Pulse is listed, with where it came from.
3. Open an item and its **Team pulse** tab. If the item has many tabs, it is under **More**. With nothing kept yet it says so.
4. Open **Take the pulse**, paste a few notes, one per line, and press **Take the pulse**. Yard asks you to approve it, because `pulse.measure` writes.
5. The tab redraws with the mood, the counts and the charts as soon as the kept value changes. The check shows in the table as a `pulse.check`, an entity of the mod's own kind.

An agent can run the read-only action too, from its box:

```sh
yard mod run pulse.count --param notes="first note
second note"
```

`pulse.measure` is refused there: an action that writes is run by a person, from ⌘K or a view.

## The steps {#steps}

`pulse.measure` shows how steps pass results along. Each step's `id` names its result, and later steps read it as `$id`:

```yaml
steps:
  - type: call            # another action of this mod, as a step
    id: counted
    action: pulse.count
    with: { notes: $notes }
  - type: ai              # the project's AI account; the answer must match the schema
    id: mood
    prompt: |
      Here are {{ $counted.lines }} notes from the team, one per line. Name the overall mood in one word, score it from 0 (awful) to 10 (great), and say why in one sentence.
      {{ notes }}
    schema:
      type: object
      required: [mood, score]
      properties: { mood: { type: string }, score: { type: number }, why: { type: string } }
  - type: kv              # kept per person (the `last` key's scope in mod.json)
    op: set
    key: last
    value: { lines: $counted.lines, mood: $mood.mood, score: $mood.score, why: $mood.why }
  - type: create          # an entity of the mod's own kind
    id: check
    kind: pulse.check
    components:
      Title: { text: "Pulse: {{ $mood.mood }} ({{ $mood.score }}/10)" }
```

The script step runs in the project's box through its computer, with a time limit; what it prints is its result. The `ai` step counts its input and output tokens on the run; a script step counts none. Every kind of step is in the [mod reference](../reference.md#steps): [script](../reference.md#script), [ai](../reference.md#ai) and [OAuth](../reference.md#oauth).

## The view {#view}

`views/dashboard.yaml` fits the `item.tab` and `doc.block` slots. An older copy may say `project.tab`; that is the old name of `item.tab` and still works. See [Slots](../views.md#slots). Its data comes from the kept value (`kv: last`) and a query of the mod's checks, and it is drawn with a `grid` of areas, `stat` boxes, an `svg` drawing whose shapes repeat with `data-each`, a `canvas` with a polyline and circles, the mod's own `component`, a collapsible `section` with a `form` that runs `pulse.measure`, and a `table`. Every element is in the [view schema](../views.md): [layouts](../views.md#layouts), [stat boxes](../views.md#stat), [drawings](../views.md#drawings) and [components](../views.md#components).

## Setup and OAuth {#setup}

Nothing in Pulse calls Acme. Its `oauth` entry and `setup.yaml` only show how a mod asks people to connect a service: the mod's **Set up** tab asks for the client id as a secret, then offers **Connect Acme**, and **Read the last pulse** tests the mod. See [Keys, webhooks and setup](../setup.md#oauth).

## Make your own from it {#make-your-own}

Rename the folder and the `id` in `mod.json` (a mod in `.yard/mods` with the same `id` as one the project already has is not loaded), change the actions and the view, and commit. To have an agent write one for you, see [Make a mod with AI](../make-with-ai.md). To share it with other projects, see [Publish your mod](../publish.md).
