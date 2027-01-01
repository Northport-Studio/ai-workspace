---
title: Research library
slug: features/research
description: Keep research docs with sources and examples, share them across projects and the org, and let agents search and cite them.
section: How-to
group: Plan in docs
order: 31
updated: 2027-01-01
covers:
  - apps/api/src/lib/research/**
  - apps/api/src/v1/research.ts
  - packages/shared/src/contract/research.ts
  - apps/web/src/lib/research/**
  - docker/box/yard.ts
---

## What it is {#what-it-is}

The research library keeps what you and your agents found out: how a rendering
technique works, which library to pick, what was measured. A research doc is
an ordinary [doc](docs.md) of its project, with a little more on top: a layer,
a category, tags, numbered sources, how much it can be trusted, who it is
shared with, and the runs and items that used it.

Open it from **Docs** in the rail: the **Research** section of the Docs column
lists the library with a count, its layers and a **By category** tree. A
research doc opens like any other doc, with a research header, an
Overview / Details / In depth switch, and a **Research** tab in the right
column (trust, sharing, where it was used, related research and examples).

To ask for new research, pick **Research a topic**: give the topic, what it is
for, the depth, who may use it, the sources allowed and whether to keep it
fresh. Yard makes an item called "Research: <topic>" with the brief and starts
an agent on it. If no agent can start now, the item stays for you to start
later.

## Layers and categories {#layers}

Every research doc has one **layer**:

| Layer | For |
| --- | --- |
| `foundation` | The basics a field rests on, such as rendering pipelines. |
| `topic` | One subject, such as cascaded shadow maps. |
| `deep` | An in-depth study, with measurements, edge cases and visual detail. |

A **category** is a path such as `Rendering/Shadows` or `Lighting & GI`.
Filtering by `Rendering` also shows everything under it. **Tags** are free
text. Research also keeps the project it was made in, even after it moves to
the org.

A doc reads in three depths. Text before the first `##` heading, and an
`## Overview` section, is the overview. `## Details` and `## In depth` (or
`## Deep dive`) open the deeper layers. Each depth shows its own layer and the
ones above it. Write citations as `[1]`, `[1, 2]` or `[^1]`. They link to the
numbered sources, which Yard keeps for you, so a `## Sources` section in the
text is left out.

Research is **stale** when it has not been checked within its keep-fresh
period. **Refresh** asks an agent to check it again.

## Sharing across projects {#sharing}

Pick **Share…** on a research doc. Under **Who can use it** there are three
choices:

- **Only <project>**: it stays in its own project's library.
- **Chosen projects**: the projects you tick find it in their library and can
  cite it. **Who can edit** says whether only the home project, or every
  project it is shared with, may change it.
- **All of <org>**: org research. Every project sees it, including projects
  made later.

**Agents can cite it** controls whether agents of other projects see it. An
agent in its own project always does.

The library's scope switch shows "<project> + shared" (the default), "Only
<project>", or "All <org>".

## Org research {#org-research}

Org research lives in the org's **research library**, a project Yard makes the
first time research is filed or moved at org level. It does not appear in
project lists or the project switcher, and it does not count as a project.
Every member of the org can read it, and members who can edit may add to it.

When you move research to the org, it moves to the library and keeps its
"Made in <project>" tag. Its project shares are dropped, because the whole org
now sees it. Org research stays org research: you cannot narrow it back to one
project. The org's research page (Docs › Research in the org-wide scope) lists org
research, research shared between projects, and what each project made, shared
and used.

## Versions: latest or pinned {#versions}

A saved revision bumps the version (v1, v2, …). When you share with chosen
projects, **They get** is either:

- **Always the latest**: they read the newest version.
- **The version they add**: the share is pinned to the version it had when
  it was shared. The project sees "newer version" when one exists, and moves
  on when someone picks it. Newer versions are offered, not forced.

A use is recorded against the version the project sees.

## Examples and the sandbox {#examples}

An **example** is a working thing that goes with research: a scene, a model,
an animation, a material, a shader, a web demo or a test (mods may add more
kinds). It is kept in the research's home project as a
`.yard/research/examples/<name>.yexample` folder, with an `example.json`
(kind, title, entry file, parameters, measurements, the source numbers it
cites) and its files.

**Open examples** on a research doc shows them:

- **3D kinds** open in the example viewer: glTF, OBJ, STL, PLY, FBX, DAE,
  3MF or PCD, with orbit, pan and
  zoom, **Lit** or **Wire**, an A/B split to compare two variants with a
  divider you drag, and the parameters from `example.json` as controls.
- **Web** examples run in a sandbox. Their scripts run, but they have no
  network and no access to Yard or your session. The phone, tablet and
  desktop buttons set the width the page is shown at.
- **Shader** examples show compile errors with your shader's own line
  numbers and the line itself, not the lines Yard adds in front of it.
- **Every other file opens** too, so an example needs no page of its own:
  CSV and TSV as a table with a **Chart** switch, JSON as a tree, Jupyter
  notebooks as their saved cells and outputs (Yard never runs them; HTML
  outputs stay in the sandbox), images, SVG, video, audio, PDF, Markdown and
  code as previews. Anything else is listed with **Open**, **Download** and
  **Open in Files**. The file switcher above the file, or the inspector's
  file list, shows another file of the example.
- **Playgrounds.** A web page in an example can report back while you play
  with it: it gets the parameters with `yard.on("data", ({ params, variant })
  => …)` and may post `{ type: "yard:measure", name, value, unit }` and
  `{ type: "yard:log", text }` to its parent. The inspector shows them under
  **Live**. Yard keeps only messages from that frame, up to 4 KB each.
- **Mod viewers.** A mod can add a viewer in the `research.example` slot for
  the formats or kinds it names (see [Views](../mods/views.md)).

Yard picks the viewer from the kind and the files. Set `"viewer"` in
`example.json` to force one: `auto` (the default), `three`, `web`, `files`,
or a mod view as `<mod>/<view>`.

## Agents and `yard research` {#agents}

Before an agent plans work, it searches the library for the task's topics. It
cites what it used, files new research with its sources, and builds examples
for visual or technical work. It does all of this with `yard research` in its
box. An agent sees its own project's research, plus shared and org research
that **Agents can cite**. `show` and `cite` record a use with the agent's run,
so the doc's **Used by** list shows where it went. In the Ask panel, an
answer's run card lists the research that run used under **Research used**,
each with its depth and version. Select one to open it.

### search {#yard-research-search}

Searches everything this project may use: its own research, research shared
with it, and the org's. Stale research is marked.

```sh
yard research search "shadow maps" --layer topic --category Rendering
```

### list {#yard-research-list}

Lists by scope. With no `--scope`, it lists this project's own research.
`shared` adds research shared with the project, and `org` lists org research.

```sh
yard research list --scope shared --layer deep
```

### show {#yard-research-show}

Prints one doc with its numbered sources, by id or by (part of) its title.
`--depth overview` prints its headings only. `details` (the default) prints
the doc, its sources and examples, and `deep` adds related research. The use
is recorded for the run.

```sh
yard research show "cascaded shadow" --depth details
```

### new {#yard-research-new}

Files new research in this project, or with `--scope org` in the org's library
as made in this project. The Markdown comes from `--file`, or from standard
input with `--file -`, up to 60,000 characters. Give each source with
`--source "<title> <url>"`, in the order the doc numbers them.

```sh
yard research new "Cascaded shadow maps" --layer topic --category "Rendering/Shadows" \
  --file notes.md --source "GPU Gems 3, ch. 10 https://developer.nvidia.com/gpugems" \
  --tag shadows --refresh-days 90
```

### update {#yard-research-update}

Saves a new version of the doc. `--source` replaces the sources.

```sh
yard research update res_8k2… --file notes.md --summary "Adds PCF measurements"
```

### cite {#yard-research-cite}

Records that this work used the research, for an item or for a file it went
into.

```sh
yard research cite "cascaded shadow" --item SHOP-42
yard research cite res_8k2… --file src/render/shadows.ts
```

### share {#yard-research-share}

Shares it only here (`project`), or with the projects named with `--to`
(`projects`). Add `--pinned` to have them keep the version shared now. Only
editors of the research's home project can share it. Moving research to the
org is done from its **Share…** dialog.

```sh
yard research share res_8k2… --scope projects --to api --to docs --pinned
```

### example add {#yard-research-example-add}

Copies a folder of this project into a new example of the research. The
folder must be inside the project, on the same computer as the research. An
`example.json` in the folder gives the entry file, parameters, measurements,
the sources it cites and the viewer. `--entry` and `--viewer` override it.

```sh
yard research example add res_8k2… --kind web --title "CSM demo" --dir demos/csm --entry index.html
```

`example.json` looks like this:

```json
{
  "entry": "index.html",
  "params": { "cascades": { "value": 4, "min": 1, "max": 8, "step": 1 } },
  "measurements": { "frameMs": 4.2 },
  "citations": [1, 2],
  "viewer": "auto"
}
```

The research library is a feature you can turn off for an org or a project.
While it is off, `yard research` says so and does nothing.
