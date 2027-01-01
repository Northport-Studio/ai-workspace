/**
 * Checklists are part of Yard (spec D5), always on: no longer a mod anyone turns on or off, and not on the Mods page.
 * They still run on the mod runtime, with the entities, actions and views they had as the `checklist` mod, so nothing
 * changes for what was kept: `checklist.item` entities, the `ui.show` value each member chose (`mod_kv` under
 * `checklist`), and the agent tools `checklist.add`, `checklist.toggle` and `checklist.open` (`yard mod run
 * checklist.add …`). The view draws on an item's tab, in the sidebar and in a doc.
 *
 * The files live here, in the API's module graph, so the compiled `yard` executable and the API image carry them.
 * `lib/mods/catalog.ts` loads them as a By Yard entry that is always on (`CORE_MOD_IDS`).
 */
import type { ModFiles } from "@yard/shared/contract";

export const CHECKLIST_ID = "checklist";

const manifest = {
	id: CHECKLIST_ID,
	name: "Checklist",
	version: "1.0.0",
	by: "yard",
	icon: "list-checks",
	description: "A short checklist on an item, in the sidebar or in a doc. Agents can add and tick items too.",
	entities: { "checklist.item": ["Title", "Status", "Context"] },
	actions: {
		"checklist.add": {
			label: "Add a checklist item",
			description: "Adds an item to the checklist of the current project.",
			params: {
				title: { type: "text", required: true, description: "What to do" },
				project: { type: "text", description: "The project id; the current project when left out" },
			},
			steps: "actions/add.yaml",
			write: true,
		},
		"checklist.toggle": {
			label: "Tick or untick an item",
			for: "checklist.item",
			params: { item: { type: "entity", required: true }, done: { type: "bool", required: true } },
			steps: "actions/toggle.yaml",
			write: true,
		},
		"checklist.open": {
			label: "Open checklist items",
			description: "The items not yet done. Reads only.",
			steps: "actions/open.yaml",
		},
	},
	views: ["views/checklist.yaml"],
	rules: "rules.md",
	kv: { "ui.show": { scope: "member" } },
};

const RULES = "The project may have a checklist (kind `checklist.item`). When you finish something on it, tick it with `checklist.toggle`. When the person asks you to remember a to-do for the project, add it with `checklist.add` rather than writing it in a doc.\n";

const ADD = `steps:
  - type: create
    id: item
    kind: checklist.item
    components:
      Title: { text: "{{ title }}" }
      Status: { state: todo, label: To do }
  - type: return
    value: { id: $item.id, title: $title }
`;

const OPEN = `steps:
  - type: query
    id: items
    kind: checklist.item
    where: { Status.state: todo }
    limit: 100
  - type: return
    value: $items
`;

const TOGGLE = `steps:
  - type: set
    entity: $item
    components:
      Status: { state: "{{ done ? 'done' : 'todo' }}", label: "{{ done ? 'Done' : 'To do' }}", tone: "{{ done ? 'success' : 'neutral' }}" }
  - type: return
    value: { item: $item, done: $done }
`;

const VIEW = `title: Checklist
slot: [item.tab, sidebar.section, doc.block]
data:
  items:
    query: { kind: checklist.item, where: { Status.state: $prefs.show }, sort: Title.text }
  all:
    query: { kind: checklist.item }
body:
  - row:
      align: between
      children:
        - text: { text: "{{ count(where(all, 'Status.state', 'done')) }} of {{ len(all) }} done", style: heading }
        - filter: { bind: prefs.show, options: [todo, done] }
  - progress: { value: "{{ count(where(all, 'Status.state', 'done')) }}", max: "{{ len(all) }}" }
  - table:
      rows: items
      empty: Nothing here yet. Add the first item below.
      columns:
        - { field: Title.text, label: Item, link: entity }
        - { field: Status, label: State, as: status }
      rowActions:
        - { label: "{{ $row.Status.state == 'done' ? 'Reopen' : 'Mark done' }}", action: checklist.toggle, with: { item: $row.id, done: "{{ $row.Status.state != 'done' }}" } }
  - form:
      submit: { label: Add, action: checklist.add, with: { project: $project.id } }
      fields:
        - { name: title, label: New item, placeholder: What needs doing?, required: true }
`;

/** The checklist's files, as the mod runtime reads a mod's folder. */
export const CHECKLIST_FILES: ModFiles = {
	"mod.json": `${JSON.stringify(manifest, null, 2)}\n`,
	"rules.md": RULES,
	"actions/add.yaml": ADD,
	"actions/open.yaml": OPEN,
	"actions/toggle.yaml": TOGGLE,
	"views/checklist.yaml": VIEW,
};
