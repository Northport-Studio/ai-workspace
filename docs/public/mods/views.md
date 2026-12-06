---
title: View schema
slug: mods/views
description: Show a list, a chart, a form or a button anywhere in Yard by declaring it in a file. No front-end code, and it looks like the rest of Yard on a desktop and a phone.
section: Reference
group: Mods
order: 4
updated: 2026-12-06
covers:
  - packages/shared/src/view/*.ts
  - packages/shared/ui/view/*
  - apps/web/src/lib/views/*
  - packages/shared/src/doc/view-block.ts
  - apps/web/src/lib/editor/view-blocks.svelte.ts
  - apps/web/src/lib/editor/DocViewBlock.svelte
---

# View schema

A **view** is what a mod shows: a Jira issue list in the sidebar, a payouts chart on a project, a button that starts a project from the issues you picked. You write it as a small YAML or JSON tree. Yard draws it with its own components and design tokens, in light and dark, at any width.

```yaml
# mods/jira/views/issue-list.yaml
title: Issues from Jira
slot: [sidebar.section, project.tab, doc.block]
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

A view says which slots it fits with `slot`. The slots are `sidebar.section`, `pane.tab`, `project.tab`, `project.overview.card`, `home.card`, `doc.block`, `chat.card`, `canvas.block`, `entity.hover`, `settings.section` and `everything.view`. On a phone the same slots use the phone layout.

### In a doc {#doc-block}

A view with the `doc.block` slot is listed under **Blocks** when you type `/` in a doc. Picking it puts a view block in the doc that draws the view live, with its buttons. Drag a chart, a task or a mod's thing from Everything into a doc and it is drawn there too: a chart as a chart that follows its data, anything else as a card that opens it. The doc is added to the chart's **Used in**.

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
| `kv: name` | A value kept for you (`member`), the project or the org, with a `default`. |
| `action: mod.name` | What an action that only reads answers. An action that writes cannot be used as data. |
| `value: …` | A fixed value. |

A view also has its slot's context: `$entity`, `$project`, `$me`, `$selection` (the rows you picked) and `prefs`. When an entity changes, the view reads its data again on its own.

## Bindings and expressions

Wherever text goes, `{{ … }}` is an expression. A value that starts with `$` reads from the context. A field is a component and a key: `Title.text`, `Status.state`, `jira.Priority.level`. Expressions have arithmetic, comparisons, `&&`, `||`, `?:` and the functions `len`, `sum`, `avg`, `min`, `max`, `count`, `pluck`, `where`, `first`, `last`, `includes`, `format`, `upper`, `lower`, `default` and `round`. They cannot reach anything outside the view's data.

Any element can take `when: <expression>`, and it shows only while the expression is true.

## Elements

| Group | Elements |
| --- | --- |
| Layout | `stack`, `row`, `grid`, `card`, `section` (collapsible), `tabs`, `split`, `divider`, `spacer`, `toolbar` |
| Text | `text` (style, tone, weight, font), `markdown`, `code`, `kbd` |
| Data | `table` (selection, row actions, links), `list`, `board`, `keyvalue`, `tree`, `timeline` |
| Charts | `chart`: `line`, `area`, `bar`, `stacked`, `pie`, `donut`, `number` (with a delta), `sparkline`, `heatmap`, `funnel`, `scatter`, `table` |
| Status | `status`, `badge`, `progress`, `meter`, `avatar`, `person`, `date` |
| Media | `image`, `file`, `embed`, `frame` (a custom element) |
| Input | `button`, `menu`, `form`, `input`, `textarea`, `select`, `toggle`, `filter` |
| Feedback | `empty`, `loading`, `error` |

Values can be formatted as `number`, `percent`, `money` (or `money:EUR`), `bytes`, `date`, `datetime` or `relative`.

On a phone, or in any place narrower than 480 px, a `table` shows each row as a card: the first column as its title, the others under it. `mobile` changes that: `mobile: { as: table }` keeps the table (it scrolls sideways), and `mobile: { fields: [Title.text, Status.state] }` picks which columns a card shows. A `grid` keeps each column at least 8rem wide, so `columns: 3` wraps to fewer columns on a phone.

If you make a mistake, such as an unknown element, a prop that element doesn't take, or a column without a field, the view isn't loaded. The error gives the path to the mistake, for example `body.0.table.columns`.

## Actions

A button, a menu item, a row action or a form calls an action:

- `<mod>.<name>` is one of the mod's own actions, or another mod's that it lists under `needs`.
- `core.<name>` is one of Yard's own actions: `core.entity.create`, `core.entity.set`, `core.entity.delete` and more as Yard's features become mods.
- `open:<ref>` opens an entity in a pane.
- `agent:<name>` asks an agent, with the arguments as its context.

`with` gives the action its arguments, read from the context: `$selection`, `$row`, `$project.id` or `"Fix {{ title }}"`. `needs: selection` keeps the button off until something is picked. An action that changes data always asks before it runs. A view can't call another mod's action unless the mod lists it under `needs`.

## Custom elements

When the elements aren't enough, such as a 3D viewer or a map, a mod can ship a script and show it with `frame: { src: elements/map.js }`. The script runs in a sandboxed frame:

- The sandbox is `allow-scripts` only, so the frame has its own origin and can't reach your cookies, Yard's storage or the page around it.
- Its content security policy allows only its own code and the mod's files, with no network.
- It gets its data through `yard.on("data", …)` and calls actions with `yard.call(action, args)`, under the same rules as a button.
