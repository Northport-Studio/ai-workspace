import { defineStory } from "../story.ts";
import MiscStats from "./MiscStats.svelte";

const section = "stats";

export default [
	defineStory({
		component: "QuickStartRow",
		title: "QuickStartRow",
		section,
		note: "a step of the guide as a row of its list: done (no button), the next open step (the guide's one primary button), an open step, one being opened, one that cannot be done right now",
		render: MiscStats,
		surface: "paper",
		argTypes: { rowState: { control: "select", options: ["done", "primary", "open", "busy"], label: "State" }, title: { control: "text" }, action: { control: "text" }, disabled: { control: "boolean" } },
		args: { kind: "QuickStartRow", rowState: "primary", title: "Invite someone", action: "Invite", disabled: false },
		presets: { Done: { rowState: "done", title: "Connect a repository" }, Primary: {}, Open: { rowState: "open", title: "Work now", action: "Start a small change" }, Busy: { rowState: "busy", title: "Read your numbers", action: "Add a source" }, Disabled: { rowState: "open", title: "Write a spec", action: "Plan a task", disabled: true } },
	}),
	defineStory({
		component: "GettingStartedGuide",
		title: "GettingStartedGuide",
		section,
		note: "Getting started as Home shows it while the guide is open: the workspace's name, how many of the ten are done, three groups of steps and Hide the guide; only the first open step is primary; a viewer's has no buttons",
		render: MiscStats,
		surface: "paper",
		argTypes: { done: { control: "number", min: 0, max: 10 }, viewer: { control: "boolean", label: "Viewer" }, notice: { control: "text" } },
		args: { kind: "GettingStartedGuide", done: 2, viewer: false, notice: "" },
		presets: { Open: {}, "Viewer, runner offline": { viewer: true, notice: "The runner is offline, so boards and projects cannot be changed right now. Those steps open again when it is back." } },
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
