import { defineStory } from "../story.ts";
import ItemsPhoneSheetsStory from "./ItemsPhoneSheetsStory.svelte";

/* W20: Items on a phone, Start work and the views in bottom sheets (44px rows). */
export default [
	defineStory({
		component: "StartWorkSheet",
		title: "StartWorkSheet",
		section: "collections",
		note: "Items on a phone (W20): Start work's split button and caret menu as a bottom sheet: the agent and account (grouped by account), Plan first, where it runs, and a full-width Start; every row is 44px",
		render: ItemsPhoneSheetsStory,
		frame: { width: 420, height: 680 },
		argTypes: { planFirst: { control: "boolean", label: "Plan first" }, places: { control: "boolean", label: "Places" }, busy: { control: "boolean", label: "Starting" } },
		args: { kind: "start", planFirst: false, places: true, busy: false },
		presets: { Default: {}, "Plan first": { planFirst: true }, "One place": { places: false }, Starting: { busy: true } },
	}),
	defineStory({
		component: "ViewsSheet",
		title: "ViewsSheet",
		section: "collections",
		note: "Items on a phone (W20): the view switch (List, Board, Cycles, Backlog, Projects table, Ready to ship) as a bottom sheet; the one shown is ticked and picking one closes it",
		render: ItemsPhoneSheetsStory,
		frame: { width: 420, height: 680 },
		argTypes: {},
		args: { kind: "views" },
		presets: { Views: {} },
	}),
];
