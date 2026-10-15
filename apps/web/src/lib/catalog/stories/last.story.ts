import { defineStory } from "../story.ts";
import LastBoardList from "./LastBoardList.svelte";
import LastNav from "./LastNav.svelte";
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
		component: "WorkspaceNav",
		title: "WorkspaceNav",
		section: "navigation",
		note: "the one sidebar of a workspace: places, content sections, boards with their groups, the foot and the runner; resized by its right edge, collapsed it is a rail of icons",
		render: LastNav,
		surface: "deep",
		frame: { height: 780 },
		argTypes: {
			open: { control: "boolean" },
			boards: { control: "boolean", label: "Boards section" },
			runner: { control: "select", options: ["connected", "offline"] },
		},
		args: { open: true, boards: true, runner: "connected" },
		presets: {
			"With boards": {},
			"Without boards": { boards: false },
			Collapsed: { open: false },
			"Runner offline": { runner: "offline" },
		},
	}),
	defineStory({
		component: "BoardList",
		title: "BoardList",
		section: "navigation",
		note: "the blocks of a tab, or everything pinned, in collapsible sections: click selects, Ctrl or Cmd adds, Shift takes the rows between; a group brings its blocks indented",
		render: LastBoardList,
		surface: "deep",
		argTypes: {
			label: { control: "text" },
			sections: { control: "number", min: 1, max: 4, step: 1, label: "Sections shown" },
			pinAction: { control: "boolean", label: "Unpin button and section action" },
		},
		args: { label: "Pinned blocks", sections: 4, pinAction: true },
		presets: { Default: {}, "On a phone": { sections: 2, pinAction: false }, "Plain rows": { pinAction: false } },
	}),
];
