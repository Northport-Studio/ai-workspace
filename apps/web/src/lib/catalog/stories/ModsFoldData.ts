/**
 * Fixtures for the Mods page (D5): add-ons only, the ones Yard makes and ones people added, and the core checklist's
 * view (O39) with a few items.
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

export const FOLD_MODS: ModSummary[] = [
	mod("studio", "Studio", "film", "Videos, clips and posts about what the projects make.", { surfaces: ["pane.tab", "item.tab", "entity.hover"] }),
	mod("jira", "Jira", "plug", "Two-way sync between a Jira project and the project's items.", { surfaces: ["item.tab", "agent.tools"] }),
	mod("local-models", "Local models", "cpu", "Run agents on models served from your own machines.", { on: false, installs: [{ scope: "workspace", scopeId: "ws_demo", enabled: false, version: "1.0.0", settings: null }], surfaces: ["agent.tools"] }),
	mod("payouts", "Stripe payouts", "credit-card", "A card for each payout in chats, and a weekly total.", { source: "project", home: "project", by: "Mia", surfaces: ["chat.card", "home.card"] }),
];

/** The core checklist's view (`apps/api/src/lib/checklist/core-mod.ts`), as the API hands it to the page (normalized). */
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
