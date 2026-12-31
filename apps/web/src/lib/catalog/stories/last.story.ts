import { defineStory } from "../story.ts";
import LastBoardList from "./LastBoardList.svelte";
import LastNav from "./LastNav.svelte";
import ContextTrayStory from "./ContextTrayStory.svelte";
import LastStats from "./LastStats.svelte";

const statStates = ["number", "graph", "bars", "table", "funnel", "customers", "working", "proposal", "proposal over answer", "editing", "error", "error over answer", "missing", "loading", "empty"];

export default [
	defineStory({
		component: "StatBlock",
		title: "StatBlock",
		section: "stats",
		note: "one question to a database, on a board: a number, a graph or a table; working, a query to approve, the query being edited, an error, the card gone, loading, or nothing asked yet",
		render: LastStats,
		surface: "canvas",
		argTypes: {
			variant: { control: "select", options: statStates },
			title: { control: "text" },
			database: { control: "text" },
			canEdit: { control: "boolean", label: "Can edit" },
			tagged: { control: "boolean", label: "Tagged (Insights card)" },
		},
		args: { variant: "number", title: "New signups, last 7 days", database: "atlas-production", canEdit: true, tagged: false },
		presets: Object.fromEntries(statStates.map((s) => [s, { variant: s }])),
	}),
	defineStory({
		component: "Sidebar",
		title: "Sidebar",
		section: "navigation",
		note: "the one sidebar of a workspace, on stone: the switcher, New, the places (Home, Projects, Files, Search), Active (the open projects with their state in a word, the current one lichen), Show N more / Show less to unfold the rest in place, Pinned folded to its count, Runs (Monitors, Apps); what is new for you bold with a dot and an @ count for mentions, read rows muted, and an Unread section for tasks and cycles; and Workspace settings and the account at its foot; an item dragged over a project shows the dashed drop row with Add; resized by its right edge, a drawer on a narrow window or a phone (40px rows, close at its edge)",
		render: LastNav,
		surface: "deep",
		frame: { height: 780 },
		argTypes: {
			pinsOpen: { control: "boolean", label: "Pinned unfolded" },
			failing: { control: "boolean", label: "A monitor failing" },
			drawer: { control: "boolean", label: "Drawer" },
			viewer: { control: "boolean", label: "Viewer (no New)" },
			selected: { control: "boolean", label: "Projects selected (⌘-click)" },
			unread: { control: "boolean", label: "Unread" },
		},
		args: { pinsOpen: false, failing: true, drawer: false, viewer: false, selected: false, unread: false },
		presets: {
			Default: {},
			"Pinned unfolded": { pinsOpen: true },
			Drawer: { drawer: true },
			Viewer: { viewer: true },
			"Nothing failing": { failing: false },
			Selected: { selected: true },
			Unread: { unread: true },
		},
	}),
	defineStory({
		component: "ContextTray",
		title: "ContextTray",
		section: "navigation",
		note: "the context box above New project: what was gathered from anywhere as chips; its header opens the menu (remove, start a project, attach, pin all, clear), its grip drags it all as one group; while anything is dragged it takes the drop, even empty",
		render: ContextTrayStory,
		surface: "deep",
		argTypes: { count: { control: "number", min: 0, max: 3, step: 1, label: "Things in it" }, dragging: { control: "boolean", label: "A drag is on" } },
		args: { count: 3, dragging: false },
		presets: { "Three things": {}, "Empty, a drag is on": { count: 0, dragging: true }, "A drag is on": { dragging: true } },
	}),
	defineStory({
		component: "BoardList",
		title: "BoardList",
		section: "navigation",
		note: "the blocks of a tab in collapsible sections: click selects, Ctrl or Cmd adds, Shift takes the rows between; a group brings its blocks indented",
		render: LastBoardList,
		surface: "deep",
		argTypes: {
			label: { control: "text" },
			sections: { control: "number", min: 1, max: 4, step: 1, label: "Sections shown" },
			actions: { control: "boolean", label: "Row and section actions" },
		},
		args: { label: "On this tab", sections: 4, actions: true },
		presets: { Default: {}, "On a phone": { sections: 2, actions: false }, "Plain rows": { actions: false } },
	}),
];
