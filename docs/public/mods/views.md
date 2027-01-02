---
title: View schema
slug: mods/views
description: Show a list, a chart, stat boxes, a drawing, a laid-out dashboard, a form or a button anywhere in Yard by declaring it in a file, or have the AI draft one in a chat. No front-end code, and it looks like the rest of Yard on a desktop and a phone.
section: Reference
group: Mods
order: 4
updated: 2027-01-02
covers:
  - apps/web/src/lib/shell/mod-slots.svelte.ts
  - apps/web/src/lib/shell/chip/hover-views.ts
  - apps/web/src/lib/shell/chip/HoverPreview.svelte
  - apps/web/src/lib/chat/AgentReply.svelte
  - scripts/lib/stateless.ts
  - packages/shared/src/view/*.ts
  - apps/web/src/lib/mods/modules.ts
  - packages/shared/ui/view/*
  - apps/web/src/lib/views/*
  - packages/shared/src/doc/view-block.ts
  - apps/web/src/lib/editor/view-blocks.svelte.ts
  - apps/web/src/lib/editor/DocViewBlock.svelte
---

# View schema

A **view** is what a mod shows: a Jira issue list in the sidebar, a payouts chart on a project, a button that starts a project from the issues you picked. You write it as a small YAML or JSON tree. Yard draws it with its own components and design tokens, in light and dark, at any width.

```yaml
# views/issue-list.yaml, in a Jira mod's folder
title: Issues from Jira
slot: [sidebar.section, item.tab, doc.block]
needs: [core.project.create]
data:
  issues:
    query: { kind: jira.issue, where: { Status.state: $prefs.status }, sort: -Due.on }
body:
  - row:
      align: between
      children:
        - text: { text: "{{ len(issues) }} issues", style: heading }
        - filter: { bind: prefs.status, options: [todo, doing, done] }
  - table:
      rows: issues
      select: multi
      columns:
        - { field: Title.text, link: entity }
        - { field: Status, as: status }
        - { field: Assignee.name, as: person }
        - { field: jira.Priority.level, label: Priority, as: badge }
  - toolbar:
      - button: { label: "Start a project from {{ len($selection) }}", action: core.project.create, with: { from: $selection }, needs: selection }
```

## Slots

A view says which slots it fits with `slot`. A slot no view fills draws nothing. The slots are:

| Slot | Where it shows |
| --- | --- |
| `rail.app` | An app on the left rail, with its own page. It comes from a row in the mod's `nav` with `where: "top"`, not from a view. |
| `sidebar.section` | The mod's own section of the sidebar. The mod's other `nav` rows go here, under the mod's name. |
| `topbar.action` | A button in the top bar. Pressing it opens the view in a tab of the right panel. |
| `statusbar.item` | A short item in the status bar at the bottom. Pressing it opens the view in the right panel too. |
| `panel.tab` | A tab of the right panel. |
| `files.view` | A view in Files, and in a file's details under its comments. |
| `item.tab` | A tab on every item's page, under **More**. |
| `item.overview.card` | An overview card. Today it is drawn on a project's home page. |
| `home.card` | A card on the org's Home. |
| `doc.block` | A block in a doc (see [below](#doc-block)). |
| `chat.card` | A card in a chat. |
| `canvas.block` | A block on a canvas. Canvases have no page now, so a view in this slot is not shown; `doc.block` is the slot for a card in a doc. |
| `entity.hover` | The card shown while you rest on a thing's chip or link. |
| `nav.hover` | The card shown while you rest on a mod's sidebar row. |
| `research.example` | A viewer for research examples, for the formats or kinds it names in `for` (see [below](#research-example)). |
| `settings.section` | A section under **Mods** in a project's Settings. |

A mod's page is its view `views/page.json` with the slot `pane.tab`. It opens at the mod's address, such as `/<org>/<project>/board`, and is not a tab of the right panel.

Four slots were renamed. A view that still says the old name fits the new slot, and the Mods page notes the old name:

| Old name | Now |
| --- | --- |
| `pane.tab` | `panel.tab` (a view named only `pane.tab` still draws as the mod's page) |
| `everything.view` | `files.view` |
| `project.tab` | `item.tab` |
| `project.overview.card` | `item.overview.card` |

An old mod id that is [part of Yard now](mods.md#part-of-yard-now) adds nothing to any slot.

On a phone the same slots use the phone layout. There is no phone slot: a `nav` row marked `phone: true` is listed in the **More** sheet. Turn on Inspect (⌥I) to see which part of the page each slot is and which mod fills it.

### Hover cards {#hover}

An `entity.hover` view is drawn under the thing's own title, which Yard shows itself. So the view should not repeat the title: show what the title does not say, such as its state, its dates or who has it. The view gets the thing as `$entity`.

### In a research example {#research-example}

A `research.example` view draws research examples, and any example whose `example.json` names it as `"viewer": "<mod>/<view>"`. Its `for` lists what it draws: file extensions (`.las`, `*.e57`) or example kinds (`pointcloud`).

```yaml
title: Point cloud
slot: research.example
for: [.las, .laz, pointcloud]
```

The view gets the example as `$entity`: `kind` (`example`), `id`, `path`, `manifest` (the `example.json`), `files` (its paths) and `file` (the file being shown, or none). A view that names the example's kind draws the whole example. One that names an extension draws only files Yard has no viewer for (or shows as plain text), unless `viewer` names it.

### In a doc {#doc-block}

A view with the `doc.block` slot is listed under **Blocks** when you type `/` in a doc. Picking it puts a view block in the doc that draws the view live, with its buttons. Drag a chart, an item or a mod's thing from the sidebar or Files into a doc and it is drawn there too: a chart as a chart that follows its data, anything else as a card that opens it. The doc is added to the chart's **Used in**.

In the doc's Markdown a view block is a fence named `view`:

````markdown
```view
view: jira/issue-list
```

```view
entity: chart:01J9Z…
label: Revenue by week
mode: snapshot
at: 2026-12-06T10:00:00.000Z
```
````

`view` is `<mod>/<view>`, and `entity` is a stored thing's key. Give one of them, not both. `mode: snapshot` draws a chart as it was at `at`. A view the person does not have on says so in place of the view.

## Data

Each name under `data` becomes a value that the body can read:

| Source | What it reads |
| --- | --- |
| `query: { kind, has, where, q, sort, limit }` | Entities of a kind. A single value in `where` is filtered on the server. A list, or a binding to a filter's picks, is filtered in the view. When nothing is picked, nothing is filtered. |
| `entity: $entity` | One entity. |
| `kv: name` | A value the mod keeps under that name (a `kv` step writes it), for you (`member`, the default), the project (`scope: project`) or the org, with a `default` while there is none. An input bound to it changes it for you in this view only. The view reads it again when the value changes (a `kv` step, or `PUT …/mods/{mod}/kv/{key}`): your own value only on your screens, the project's for everyone in the project, the org's for everyone in the org. |
| `action: mod.name` | What an action that only reads answers. An action that writes cannot be used as data. |
| `value: …` | A fixed value. |

A view also has its slot's context: `$entity`, `$project`, `$me`, `$selection` (the rows you picked) and `prefs`. When an entity changes, the view reads its data again on its own.

## Bindings and expressions

Wherever text goes, `{{ … }}` is an expression. A value that starts with `$` reads from the context. A field is a component and a key: `Title.text`, `Status.state`, `jira.Priority.level`. Expressions have arithmetic, comparisons, `&&`, `||`, `?:` and the functions `len`, `sum`, `avg`, `min`, `max`, `count`, `pluck`, `where`, `first`, `last`, `includes`, `format`, `upper`, `lower`, `default` and `round`. They cannot reach anything outside the view's data.

Any element can take `when: <expression>`, and it shows only while the expression is true.

## Elements

| Group | Elements |
| --- | --- |
| Layout | `stack`, `row`, `grid` (columns or named areas), `card` (tone), `section` (subtitle, collapsible), `tabs`, `split` (ratio), `divider`, `spacer`, `toolbar` |
| Text | `text` (`style`: display, title, heading, body, small, mono or muted; `tone`: default, muted, info, success, warning, danger or accent; weight, font), `markdown`, `code`, `kbd` |
| Data | `table` (selection, row actions, links), `list`, `board`, `keyvalue`, `tree`, `timeline` |
| Charts | `chart`: `line`, `area`, `bar`, `stacked`, `pie`, `donut`, `number` (with a delta), `sparkline`, `heatmap`, `funnel`, `scatter`, `table`; `stat` (a stat box) |
| Status | `status`, `badge`, `progress`, `meter`, `avatar`, `person`, `date` |
| Media | `image`, `file`, `embed`, `svg` (a drawing), `canvas` (declared shapes), `frame` (a custom element) |
| Reuse | `component` (a named component of this mod or another), `module` (one of Yard's own pages, see [below](#modules)) |
| Input | `button`, `menu`, `form`, `input`, `textarea`, `select`, `toggle`, `filter` |
| Feedback | `empty`, `loading`, `error` |

### Layouts {#layouts}

A `grid` with `areas` places its children by name, like CSS grid areas. Each string is a row and each name a column, and every row names the same number of columns. A child says where it goes with `area`. Below 40rem wide, on a phone or in a narrow pane, the areas stack in order.

```yaml
- grid:
    areas: ["head head", "chart side"]
    children:
      - card: { area: head, tone: accent, title: Release 4.2, children: [...] }
      - section: { area: chart, title: Opened by day, subtitle: This week, children: [...] }
      - stack: { area: side, children: [...] }
```

`tabs` takes a list of `tabs`, each with a `label` and a `body` of elements; the first one shows until another is picked. `split` takes a `ratio` such as `"2:1"` or `"1:2:1"`, and it stacks when narrow. A `card` takes a `tone` (`default`, `subtle`, `accent`, `info`, `success`, `warning`, `danger`). A `section` takes a `subtitle`, and with `collapsible: true` it folds; `collapsed: true` starts it folded.

### Stat boxes {#stat}

```yaml
- stat: { label: Opened, value: "{{ len(issues) }}", delta: "+4", good: down, trend: days, trendField: opened, caption: This week }
```

`value` and `label` are required. `format` is `number`, `percent`, `money`, `bytes` or `text`. `delta` is drawn green when it goes the good way and red when it doesn't; `good: down` says that down is good. `trend` names a list (or `trendField` picks a number from each row) and is drawn as a sparkline. `href` makes the box a link. In expressions, `spark(values, width, height)` gives the points of a sparkline and `scale(v, from, to, outFrom, outTo)` maps a number from one range to another.

### Drawings: svg and canvas {#drawings}

`svg: { markup }` draws SVG you write in the view. It is sanitized: only drawing elements are kept (shapes, paths, text, groups, gradients, `use` of an `#id` in the same drawing). Scripts, event handlers, `style`, `foreignObject`, links and any outside or `javascript:`/`data:` reference are refused, and the view isn't loaded. Colours are token names, so the drawing follows light and dark: `accent`, `accent-subtle`, `info`, `ok`, `warn`, `danger`, `fg`, `muted`, `line`, `line-strong`, `surface`, `subtle` and `bg` (`fill="accent"`, `stroke="muted"`). Any other value is used as it is written. `{{ }}` reads the view's data in attributes and text, and `data-each="rows"` repeats an element once per row, with `$item` and `$index`.

```yaml
- svg:
    title: Opened per day
    markup: |
      <svg viewBox="0 0 120 60">
        <rect data-each="days" x="{{ 10 + $index * 22 }}" y="{{ 56 - $item.opened * 5 }}" width="14" height="{{ $item.opened * 5 }}" fill="accent"/>
      </svg>
```

`canvas` draws declared shapes, with no code: `rect` (`x`, `y`, `w`, `h`, `r`), `circle` (`x`, `y`, `r`), `line` (`x`, `y`, `x2`, `y2`), `path` (`d`), `polyline` and `polygon` (`points`), and `text`. Any number can be an expression, `each` repeats a shape per row (`$item`, `$index`) and `when` shows it only while true. Colours are the same token names as in `svg`, and `none`. A canvas has a `width`, a `height` (default 300 × 150), a `title` read by screen readers and a `background`.

```yaml
- canvas:
    width: 240
    height: 120
    shapes:
      - { shape: polyline, points: "spark(pluck(days, 'closed'), 240, 100)", stroke: ok, lineWidth: 2 }
      - { shape: circle, each: days, x: "$index * 60", y: "112 - $item.closed * 10", r: 4, fill: accent }
```

### Components {#components}

A mod can name components that its own views and other mods' views use. List them under `ui` in mod.json, each pointing to a file:

```json
{ "ui": { "statRow": "ui/stat-row.json" } }
```

```json
{ "title": "Stat row",
  "params": { "opened": { "required": true }, "closed": { "default": 0 } },
  "body": [{ "grid": { "columns": 2, "children": [
    { "stat": { "label": "Opened", "value": "{{ opened }}" } },
    { "stat": { "label": "Closed", "value": "{{ closed }}" } } ] } }] }
```

A view uses it with `component: { name: statRow, with: { opened: "{{ len(issues) }}" } }`. Another mod writes `jira/statRow`. A component sees only the params it is given, never the view's data, so the same component draws the same way wherever it is used. A missing required param shows an empty state that names it. A view that uses one of its own mod's components that is not listed under `ui` isn't loaded.

Values can be formatted as `number`, `percent`, `money` (or `money:EUR`), `bytes`, `date`, `datetime` or `relative`.

A table column can name its values with `labels`, so a raw id reads as words: `{ field: kind, label: Kind, labels: { studio.clip: Clip, studio.phrase: Voice line } }`. A value without a label shows as it is.

On a phone, or in any place narrower than 480 px, a `table` shows each row as a card: the first column as its title, the others under it. `mobile` changes that: `mobile: { as: table }` keeps the table (it scrolls sideways), and `mobile: { fields: [Title.text, Status.state] }` picks which columns a card shows. A `grid` keeps each column at least 8rem wide, so `columns: 3` wraps to fewer columns on a phone.

If you make a mistake, such as an unknown element, a prop that element doesn't take, or a column without a field, the view isn't loaded. The error gives the path to the mistake, for example `body.0.table.columns`.

## Actions

A button, a menu item, a row action or a form calls an action:

- `<mod>.<name>` is one of the mod's own actions, or another mod's that it lists under `needs`.
- `core.<name>` is one of Yard's own actions: `core.entity.create`, `core.entity.set`, `core.entity.delete` and more as Yard's features become mods.
- `open:<ref>` opens an entity in a pane.
- `agent:<name>` asks an agent, with the arguments as its context.

`with` gives the action its arguments, read from the context: `$selection`, `$row`, `$project.id` or `"Fix {{ title }}"`. `needs: selection` keeps the button off until something is picked. A form sends the values of its fields by their `name`, with its submit's `with` added on top (where `$form.<name>` reads a field), so `with: { project: $project.id }` adds the project without losing what was typed. An action that changes data always asks before it runs. A view can't call another mod's action unless the mod lists it under `needs`.

## Custom elements {#custom-elements}

When the elements aren't enough, such as a 3D viewer, a map or a whole board, a mod can ship a script and show it with `frame: { src: elements/map.js }`, ship a page with `frame: { src: frames/board.html }`, or write the page in the view with `frame: { html: "…" }`. Give one of them, not both. An `.html` file's `<script src>` and `<link rel="stylesheet">` that name the mod's own files (relative to the page) are put inline; any other script or stylesheet is dropped. This works the same for a mod in Yard's folder and one imported at runtime: nothing is built. `fill: true` makes the frame fill a page's pane instead of fitting its content. The page runs in a sandboxed frame:

- The sandbox is `allow-scripts` only, so the frame has its own origin and can't reach your cookies, Yard's storage or the page around it.
- It loads Yard's frame page (`/view-frame.html`), which is then sent your page: inline `<script>` in `html` runs, as do your mod's files. If you host Yard yourself, serve that page with its own headers (see the deploy guide), not the app's content security policy.
- Its content security policy allows only its own code and the mod's files. It has no network, unless the mod lists hosts in its `needs` (`"network: api.example.com"`, see [the reference](reference.md)); then it can reach those hosts over https and nothing else.
- It is sent `data` (an expression; without it, the view's data) as plain JSON: `yard.on("data", (d) => …)` gets it when the frame is ready and again whenever it changes.
- It sets its own height: it is resized to fit its content, or it calls `yard.resize(px)`. `height` is the height until then.
- It calls actions with `yard.call(action, args)`, under the same rules as a button: the promise resolves with the action's answer, or with `{ needs_approval: true }` when the person must approve it first, and fails with the reason it was refused. Yard's own actions (`core.task.create`…) are open to it only when the mod lists them under `needs`.
- It reads with `await yard.query(kind, { where, sort, limit })`: entities of the mod's own kinds or of a kind it lists as `read: <kind>`, as the person looking sees them, up to 200. `where` takes `{ "Review.state": ["plan", "work"] }` (a list matches any value); `sort` is a field (`Title.text`), with `-` first for the other way (`-Due.on`, latest first). `yard.watch(kind, f)` calls `f` whenever one of that kind changes, and returns a function that stops it.
- `yard.open(href)` opens a page of the app: an address in the workspace, such as `/c/fix-login` (a project) or an entity's `Preview.href`, opens in the workspace the frame is in. `yard.me` is who is looking (`{ id, name }`), and `yard.theme` is `light` or `dark`, also set as `data-theme` on its `<html>`.
- A frame can't submit a `<form>` (the sandbox refuses it). To let the person write something, call `yard.compose(spec, onsubmit)` from a click. It opens Yard's own sidebar (full screen on a phone) with a one-line `title`, a `body` written in the Docs editor, and your `fields`. In the editor the person can attach files and images, and add docs, projects, blocks and repos with `@` or `/`. They come back in the markdown as `[[file:…]]`, `[[image:…]]`, `[[doc:…]]` and so on.

  ```js
  await yard.compose({
    heading: "New item", submit: "Add item",
    title: { placeholder: "What needs doing?" }, body: { placeholder: "Details, files, context" },
    fields: [{ name: "flow", label: "Flow", type: "choice", value: "spec", options: [{ value: "spec", label: "Plan first" }, { value: "direct", label: "Straight to work" }] }],
  }, async ({ title, body, fields }) => {
    if (!title.trim()) return "Give it a title.";        // shown in the sidebar, which stays open
    await yard.call("core.task.create", { title, body }); // a throw is shown the same way
  });                                                     // returning nothing closes it
  ```

  `fields` are a `select` (a list; an option's `group` heads a section), a `choice` (a row of buttons) or a `toggle`. Each has a `name`, a `label`, a `value` and, except toggles, `options` of `{ value, label }`. The promise resolves with the values once the sidebar closes, or `null` if it was cancelled. Without `onsubmit`, it closes on submit. `yard.version` is `3` or later where this is there.
- A mod that lists `read: project` can show where a project stands. `await yard.project(id)` (an entity id such as `project:c_1`, or the bare id) resolves with its `title`, `state`, `href`, its progress file as `progress` (`{ state, lastAction, updated, done, total, phases: [{ title, steps: [{ text, status }] }] }`, or null), `criteria` (`{ done, total }`), the agent's `report` (`{ markdown, updatedAt }`, or null), the files people attached as `attachments` (`{ name, size, path, attachedAt }`) and the paths of its pictures in `.yard/screenshots/` and `uploads/` as `screenshots`, newest first. A frame cannot load the app's files itself, so `await yard.image(project, path)` resolves with one of those pictures as a `data:` URL to put in an `<img>` (up to 6 MB; SVG is refused). Both read as the person looking, and fail with the reason when they may not. `yard.version` is `4` where these are there. From version `5` it also has the latest messages of its chat as `chat` (`{ role, who, text, at }`, oldest first, each cut short) and the files its branches changed as `changes` (`{ repo, path, status, additions, deletions }`).
- A frame can use Yard's own tools for work, so a board doesn't build its own. `yard.version` is `5` or later where these are there:
  - `await yard.start({ text, refs, agent, flow, task })` opens the start box on a draft: `text` prefilled, `refs` as chips (entity keys such as `doc:d_1`, `feedback:fb_2`, `file:uploads/a.png`), `agent` as `{ provider, model, runnerId }` (who works on it and the computer it runs on; none is the workspace's), `flow` `spec` or `direct`, and `task` the task the project made is linked to. The person edits and sends it; it resolves with the project made (`{ id, slug }`), or `null` if they closed it. Needs `core.task.start`.
  - `await yard.pick({ title })` opens the app's context picker and resolves with what was picked, as `{ ref, kind, label }` (`ref` an entity key). `await yard.dropped(event.dataTransfer)` reads what was dragged from the app (a doc, a feedback entry, a block, a repository's file, a link) the same way.
  - `await yard.attachFile(file)` uploads a file dropped in the frame and resolves with its `file:<path>` key, to attach with `core.task.attach`. Needs `core.task.attach`.
  - `await yard.doc(task, element)` draws the task's description doc in the Docs editor over `element`, following it as the frame scrolls, and sizes the element to it. The first time it makes the doc from the task's details and links it, which needs a click. Resolves with `{ docId, close }`. Needs `core.task.set`.
  - `await yard.reply(project, element, { to, placeholder })` draws Yard's reply box to the project's agent over `element` the same way: `@` to add the workspace's things, files (picked, pasted or dropped), a screenshot and `/` commands, with `to` (the agent that reads it, such as `Claude Code · Opus 5.5`) said above it. What is sent goes to the project's chat, with what it attaches as context. Resolves with `{ close }`; drawing it again for the same project keeps what was written. `yard.version` is `6` where this is there. Needs `core.project.reply`.

  `yard.start` and `yard.pick` open only right after a click in the frame.

  The task actions these go with take the task as its entity id (`task:t_1`) or its number (`T-12`): `core.task.attach` takes `{ task, items }` (up to 100 entity keys, as `yard.pick`, `yard.dropped` and `yard.attachFile` give them) and `core.task.detach` takes `{ task, ref }`; both resolve with the task's `items` as attached now, and refuse the whole call if the person can't see one of them. `core.task.set` also takes `docId` (the description doc, which can be linked to one task only), `repoIds` (the workspace's repositories) and `agent` with `model` and `runnerId`.
- The app's colors, radii and fonts are CSS variables in the frame (`var(--surface)`, `var(--text-muted)`, `var(--accent)`, `var(--warn-bg)`, `var(--radius-control)`, `var(--font-ui)`…), and change with the theme, so a frame that uses them looks like the rest of Yard in light and dark. A whole page can be made this way.
- It keeps values in the mod's cache with `await yard.kv.get(key, scope)` and `await yard.kv.set(key, value, scope)`, as the person looking at it. `scope` is `member` (the default), `project` or `org`, with the same rights as `PUT …/mods/{mod}/kv/{key}`: a project value needs edit rights on the project, an org value an org admin. A value is plain JSON, up to 64 KB. Both return a promise that fails with the API's message.

## Yard's modules {#modules}

`module: { src: "yard:studio" }` draws a page that ships with Yard: the `.svelte` files in `mods/studio/pages/`. This is how the [By Yard mods](by-yard.md#page-view) draw their pages: Studio's `views/page.json` is

```json
{ "id": "page", "title": "Studio", "slot": "pane.tab", "body": [{ "module": { "src": "yard:studio" } }] }
```

The page's code is loaded only when a view draws it, so a mod that is off loads none of it. Each file under `pages/` is a part of the module, at the address of its path: Studio's `pages/studio.svelte` is `/studio`, and a `[name]` folder or file takes any one segment, passed to the page as `params.name`. A module draws the part for the address it is open at, or its first part (the file named like the folder) anywhere else. It is also given the view's mod (`mod.id`, `mod.kv`, `mod.run`), so a copy of the mod under another name keeps its own data. A copy of the mod can put its own elements around the module, or leave it out and draw the page from elements alone.

Only the folders that ship with Yard are modules: `src` is `yard:` and the name of a folder in Yard's `mods/` that has `pages/`, and the manifest check refuses any other. They are compiled into Yard when it is built. A mod added at runtime (from GitHub, a project, or made in Yard) can draw them, but its own code runs in a [frame](#custom-elements), never in Yard's page. So a mod you add can change your own project, but cannot run code in Yard's page or reach another organization's data.

## Views in a chat {#chat}

The AI in a project's [chat](../features/chat.md) can draft a view in its reply, as a fenced block named `view` that holds JSON. The chat draws it in place with the same renderer as a mod's view: stat boxes, charts, a layout, a drawing. Ask for one ("show this week's signups as stat boxes and a chart") or let it offer one when a picture reads better.

````markdown
```view
{ "title": "Signups this week",
  "data": { "total": { "value": 412 } },
  "body": [{ "stat": { "label": "Signups", "value": "{{ total }}", "delta": "+12%" } }] }
```
````

A chat's view only shows what is written in it: its `data` entries are `value:` only, and its buttons don't run. When it can't be drawn, the reply says why in place of the view.

Under a drawn view, **Save to mod** turns it into a draft: pick one of the project's own mods (not one by Yard or from GitHub), or name a new one. The view is added as `views/<title>.json` and listed in mod.json, for the `chat.card` and `home.card` slots unless it named its own. Like every change to a mod, the draft shows once someone approves it on the Mods page ([Change a mod, approve or reject](drafts.md)). **Review** on the message that confirms the save opens the mod.

The [Pulse example](examples/pulse.md) has a whole item tab built from these elements: a stat grid, an SVG chart, a canvas and a component of its own.

## Stateless components {#stateless}

The components that draw views hold no data of their own. What they show comes from the view's data and the host, and what happens goes back out as events. That is why a view draws the same way in a sidebar, a doc, a chat and a phone. `bun run check:stateless` keeps it so for Yard's shared components: a view component keeps no state other than which tab is open, no shared component copies what it is given into state of its own, and none fetches or uses browser storage.
