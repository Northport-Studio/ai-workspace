import { defineStory } from "../story.ts";
import FirstRunStory from "./FirstRunStory.svelte";
import MiscStats from "./MiscStats.svelte";

const section = "stats";

export default [
	defineStory({
		component: "FirstRun",
		title: "FirstRun",
		section,
		note: "a workspace's first run, on Home: a machine, an agent, repositories; a done row says what it is, and only the next one has the primary button",
		render: FirstRunStory,
		surface: "paper",
		argTypes: { done: { control: "number", min: 0, max: 3 }, later: { control: "boolean", label: "Not now" } },
		args: { done: 2, later: true },
		presets: { "Nothing yet": { done: 0 }, "One to go": {}, Done: { done: 3 } },
	}),
	defineStory({
		component: "ColumnAccessList",
		title: "ColumnAccessList",
		section,
		note: "what the AI may read, one row per column: its name and type, why it starts as it does, and the select of AI can read and Only people; a table that is turned off cannot be changed",
		render: MiscStats,
		surface: "paper",
		argTypes: { disabled: { control: "boolean", label: "Table turned off" } },
		args: { kind: "ColumnAccessList", disabled: false },
		presets: { Editable: {}, "Turned off": { disabled: true } },
	}),
	defineStory({
		component: "StatMenu",
		title: "StatMenu",
		section,
		note: "a stat's more menu on the Insights page: Edit the query, What the AI may read with one select per result column (the menu stays open while a select is used), and All tables in Settings",
		render: MiscStats,
		surface: "paper",
		argTypes: { open: { control: "action", target: "open", label: "Open menu" }, canEdit: { control: "boolean", label: "Can edit" } },
		args: { kind: "StatMenu", open: false, canEdit: true },
	}),
	defineStory({
		component: "StatForm",
		title: "StatForm",
		section,
		note: "Add, then Stat: the database (or Connect a database), the question, and how to show the answer; Change the question on a stat that exists (its database is fixed); while the question is sent; refused",
		render: MiscStats,
		surface: "paper",
		argTypes: {
			formState: { control: "select", options: ["normal", "no database", "change", "busy", "refused"], label: "State" },
			question: { control: "text" },
			showAs: { control: "select", options: ["", "stat", "line", "table"], label: "Show as" },
		},
		args: { kind: "StatForm", formState: "normal", question: "How much storage does each plan use?", showAs: "" },
		presets: {
			Ask: {},
			"No database": { formState: "no database", question: "" },
			Change: { formState: "change", question: "New signups in the last 14 days", showAs: "stat" },
			Sending: { formState: "busy", question: "Failed payments per week", showAs: "line" },
			Refused: { formState: "refused", question: "Failed payments per week" },
		},
	}),
];
