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
		note: "the one sidebar of a workspace: the switcher and search, the context box and New project, then three panes (Workspace, Projects, Resources) that fold to their headers and resize by the edge between them, and Goals, More in workspace and the account at its foot; resized by its right edge, a drawer on a phone",
		render: LastNav,
		surface: "deep",
		frame: { height: 780 },
		argTypes: {
			folded: { control: "select", options: ["none", "workspace", "projects", "resources"], label: "Folded pane" },
			canvas: { control: "boolean", label: "A canvas open" },
			goals: { control: "boolean", label: "Has goals" },
			drawer: { control: "boolean", label: "Drawer" },
			viewer: { control: "boolean", label: "Viewer (no New project)" },
			runner: { control: "select", options: ["connected", "offline"] },
		},
		args: { folded: "none", canvas: false, goals: true, drawer: false, viewer: false, runner: "connected" },
		presets: {
			"Three panes": {},
			"Resources folded": { folded: "resources" },
			"A canvas open": { canvas: true },
			Drawer: { drawer: true },
			Viewer: { viewer: true, goals: false },
			"Runner offline": { runner: "offline" },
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
