import { defineStory } from "../story.ts";
import LastBoardList from "./LastBoardList.svelte";
import LastNav from "./LastNav.svelte";
import LastRail from "./LastRail.svelte";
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
		component: "PlaceRail",
		title: "PlaceRail",
		section: "navigation",
		note: "the rail of places beside the sidebar's list: Start work, then each place as a 32px square with its name under it on a 64px step, badges on the squares' corners, and Repositories, People and Settings (the runner's dot on it) at the foot",
		render: LastRail,
		surface: "deep",
		frame: { height: 660 },
		argTypes: {
			current: { control: "select", options: ["home", "work", "library", "chats", "files", "live", "feedback"] },
			badges: { control: "boolean" },
			runner: { control: "select", options: ["connected", "offline"] },
		},
		args: { current: "home", badges: true, runner: "connected" },
		presets: {
			Default: {},
			"No badges": { badges: false },
			"Runner offline": { runner: "offline" },
		},
	}),
	defineStory({
		component: "WorkspaceNav",
		title: "WorkspaceNav",
		section: "navigation",
		note: "the sidebar of a workspace: a rail of places with badges (PlaceRail) and one list beside it with the rows of the place on screen; the list is resized by its right edge and can be hidden, leaving the rail",
		render: LastNav,
		surface: "deep",
		frame: { height: 780 },
		argTypes: {
			open: { control: "boolean", label: "List shown" },
			place: { control: "select", options: ["home", "work", "library", "canvas", "live"] },
			runner: { control: "select", options: ["connected", "offline"] },
		},
		args: { open: true, place: "home", runner: "connected" },
		presets: {
			Home: {},
			Work: { place: "work" },
			Library: { place: "library" },
			"A canvas open": { place: "canvas" },
			Live: { place: "live" },
			"List hidden": { open: false },
			"Runner offline": { runner: "offline" },
		},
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
