/**
 * Fixtures for the Mods page with folded mods (O35) and the core mods' own views (O39): the By Yard mods as they
 * stand after the model change, nine of them part of a core app now, and the checklist view with a few items.
 */
import type { ModSummary } from "@yard/shared/contract";
import { normalizeView } from "@yard/shared/view";

const mod = (id: string, name: string, icon: string, description: string, over: Partial<ModSummary> = {}): ModSummary => ({
	id,
	name,
	description,
	by: "yard",
	icon,
	version: "1.0.0",
	source: "byyard",
	home: "byyard",
	projectId: null,
	on: true,
	feature: null,
	foldedInto: null,
	installs: [],
	surfaces: [],
	copiedTo: null,
	copiedFrom: null,
	origin: null,
	openDrafts: 0,
	problems: [],
	...over,
});

const folded = (id: string, name: string, icon: string, into: NonNullable<ModSummary["foldedInto"]>) => mod(id, name, icon, `Folded into ${into}.`, { on: false, foldedInto: into });

export const FOLD_MODS: ModSummary[] = [
	mod("sidebar", "Sidebar", "panel-left", "The column beside the rail: the org, the project you're in, the current app's views, Saved views, mods' sections and Pinned.", { surfaces: ["rail.app"] }),
	mod("composer", "Composer", "pencil", "Where you write to the agent: +, @ and /, the agent, its model and the computer it runs on."),
	mod("messages", "Messages", "chat", "Direct messages, groups and channels with the people in the org, in Chat."),
	mod("preview", "Preview", "eye", "The agent clicks through your app and shows what it saw, as an item's Preview tab and a chat card.", { surfaces: ["item.tab", "chat.card"] }),
	mod("checklist", "Checklist", "list-checks", "A short checklist on an item, in the sidebar or in a doc.", { surfaces: ["item.tab", "sidebar.section", "doc.block"] }),
	mod("studio", "Studio", "film", "Videos, clips and posts about what the projects make.", { surfaces: ["pane.tab", "item.tab", "entity.hover"] }),
	mod("feedback", "Feedback", "feedback", "An inbox for what people send from your app or a hosted form.", { surfaces: ["pane.tab"] }),
	mod("insights", "Insights", "table", "Charts and numbers from your databases, read-only.", { on: false, installs: [{ scope: "workspace", scopeId: "ws_demo", enabled: false, version: "1.0.0", settings: null }], surfaces: ["pane.tab"] }),
	mod("calendar", "Calendar", "calendar", "My entries and the ones shared with the project, by week or month.", { surfaces: ["pane.tab"] }),
	folded("tickets", "Tickets", "ticket", "items"),
	folded("plan", "Plan", "list-checks", "items"),
	folded("actions", "Actions", "zap", "automations"),
	folded("health-checks", "Health checks", "activity", "automations"),
	folded("docs", "Docs", "file-text", "docs"),
	folded("prototypes", "Prototypes", "frame", "prototypes"),
	folded("hosting", "Hosting", "globe", "apps"),
	folded("running", "Running", "play", "runs"),
	folded("everything", "Everything", "folder", "files"),
];

/** mods/checklist/views/checklist.yaml, as the API hands it to the page (normalized). */
export const CHECKLIST_VIEW = normalizeView({
	title: "Checklist",
	slot: ["item.tab", "sidebar.section", "doc.block"],
	data: { items: { query: { kind: "checklist.item", where: { "Status.state": "$prefs.show" }, sort: "Title.text" } }, all: { query: { kind: "checklist.item" } } },
	body: [
		{ row: { align: "between", children: [{ text: { text: "{{ count(where(all, 'Status.state', 'done')) }} of {{ len(all) }} done", style: "heading" } }, { filter: { bind: "prefs.show", options: ["todo", "done"] } }] } },
		{ progress: { value: "{{ count(where(all, 'Status.state', 'done')) }}", max: "{{ len(all) }}" } },
		{
			table: {
				rows: "items",
				empty: "Nothing here yet. Add the first item below.",
				columns: [
					{ field: "Title.text", label: "Item", link: "entity" },
					{ field: "Status", label: "State", as: "status" },
				],
				rowActions: [{ label: "{{ $row.Status.state == 'done' ? 'Reopen' : 'Mark done' }}", action: "checklist.toggle", with: { item: "$row.id", done: "{{ $row.Status.state != 'done' }}" } }],
			},
		},
		{ form: { submit: { label: "Add", action: "checklist.add", with: { project: "$project.id" } }, fields: [{ name: "title", label: "New item", placeholder: "What needs doing?", required: true }] } },
	],
});

const item = (id: string, title: string, state: "todo" | "done") => ({ id: `checklist.item:${id}`, kind: "checklist.item", components: { Title: { data: { text: title } }, Status: { data: { state } } } });
export const CHECKLIST_ITEMS = [item("a", "Write the release notes", "done"), item("b", "Check the EU card refunds on staging", "todo"), item("c", "Ask Mia to review the copy", "todo"), item("d", "Tag v0.9.0", "done")];
