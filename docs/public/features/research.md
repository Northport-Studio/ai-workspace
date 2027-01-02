---
title: Research library
slug: features/research
description: Keep research docs with sources and examples, share them across projects and the org, and let agents search and cite them.
section: How-to
group: Plan in docs
order: 31
updated: 2027-01-02
covers:
  - apps/api/src/lib/research/**
  - apps/api/src/v1/research.ts
  - packages/shared/src/contract/research.ts
  - apps/web/src/lib/research/**
  - docker/box/yard.ts
---

## What it is {#what-it-is}

The research library keeps what you and your agents found out: how a rendering
technique works, which library to pick, what the papers on a topic show. A
research doc is an ordinary [doc](docs.md) of its project, filed under a topic,
with its papers and sources, links to related research, and a record of the
work that used it.

Open it with **Research** in the Docs column. The column lists the topics under
it, and the docs of the topic that is open.

## Ask for research {#ask}

Write what should be researched in the box at the top of the **Research** page:
a topic, a question or a direction. Press Enter. That is all there is to fill
in.

An agent starts on it in a chat of yours, and the topic shows under **Being
researched** with what the agent is doing. Select it to open the chat: to
follow along, answer a question or change the direction. Everyone who can see
the project sees what is being researched in it.

The agent:

1. looks at the research there is, and extends a doc that covers the topic
   instead of writing a second one;
2. picks the topic to file it under, one the library already uses when it fits;
3. finds the neighbouring concepts and says how they relate;
4. opens papers and primary sources for each part of the topic. What it could
   not open or confirm is listed under **Not verified**, not cited;
5. files an overview, and a doc of its own for a neighbouring concept when there
   is enough to say about it. The docs link to each other.

When a topic is broad, the agent first lists the docs it would write and asks
which ones you want.

You can ask the same way in any chat with an agent: in Ask Yard, in a task's
chat or in a direct message. "Research how others do offline sync" is enough.
Nothing becomes a task unless you ask for one. Only what you ask for on the
Research page is listed under **Being researched**; what an agent files from
another chat shows in the library when it is done.

An agent that runs without access to the web says so instead of writing from
memory.

## Read a research doc {#reading}

A research doc opens to read: its topic, a summary, the text, then:

- **Related research**: the docs its text links to, the docs that link to it,
  and others on the same topic.
- **Papers and sources**: each with its link, who wrote it and when, and what it
  shows. Numbers such as `[1]` in the text lead to them.

The **Research** tab beside it has how sure the doc is, when it was last
checked, its examples, who it is shared with and where it was used.

**Edit** opens the text in the editor. A `## Sources` section in the text is
left out when reading, because Yard keeps the sources itself.

Research that has a keep-fresh period and was not checked within it is **due
for a check**. **Refresh research** has an agent check any doc again, in a chat
of yours, and save what changed as a new version.

On the org-wide **Research** page you see org research and the research of every
project you can open. Asking there also lets you choose the project the agent
works in.

## Topics, tags and layers {#layers}

A topic is a **category**: a path such as `Rendering/Shadows`. Showing
`Rendering` also shows everything under it. **Tags** are free text that the
search finds. Research also keeps the project it was made in, even after it
moves to the org.

Agents may also give a doc a **layer**: `foundation` (the basics of a field),
`topic` (one subject, the default) or `deep` (an in-depth study). It is there
for `yard research list --layer`; the pages do not ask for it or show it.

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

A project's Research page shows its own research, what is shared with it and org
research. A chip says where a doc comes from when it is not the project's own.

## Org research {#org-research}

Org research lives in the org's **research library**, a project Yard makes the
first time research is filed or moved at org level. It does not appear in
project lists or the project switcher, and it does not count as a project.
Every member of the org can read it, and members who can edit may add to it.

When you move research to the org, it moves to the library and keeps its
"Made in <project>" tag. Its project shares are dropped, because the whole org
now sees it. Org research stays org research: you cannot narrow it back to one
project.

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

Every agent knows the library, in whatever chat it works. Before it plans work it
searches the library for the task's topics, and it cites what it used. It does
this with `yard research` in its box. An agent sees its own project's research, plus shared and org research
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
as made in this project. Only the title and the Markdown are needed. The Markdown
comes from `--file`, or from standard input with `--file -`, up to 60,000
characters.

```sh
yard research new "Cascaded shadow maps" --file notes.md
```

With no `--category`, Yard files it under a category of the library that its
title, summary or tags name, else under `General`, and prints which. Give each source in the order
the doc numbers them: its title, who wrote it and when, what it shows, and the
link, with `|` between them. The title and the link alone will do.

```sh
yard research new "Cascaded shadow maps" --file notes.md --category "Rendering/Shadows" \
  --summary "Four cascades cover a city block at 2 ms." \
  --source "GPU Gems 3, ch. 10 | Dimitrov, 2007 | Splitting the view keeps near shadows sharp https://developer.nvidia.com/gpugems" \
  --tag shadows --refresh-days 90
```

Link another research doc in the text with `[[research:<res_…>]](<title>)`. The
link shows under **Related research** on both docs.

### update {#yard-research-update}

Saves a new version of the doc. `--source` replaces the sources, and
`--category` files it elsewhere.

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
