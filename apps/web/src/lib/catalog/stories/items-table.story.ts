import { defineStory } from "../story.ts";
import ItemsTableStory from "./ItemsTableStory.svelte";

/* W22: Items › Projects table. */
export default [
	defineStory({
		component: "ItemsTable",
		title: "ItemsTable",
		section: "collections",
		note: "Items › Projects table (W22): the items with work in the old Projects page's groups (Needs you, Working, Ready to review, Ready to ship, Merged, Stopped, Draft) on .p-table with .p-pgroup heads; Agent, Branch, Diff, PR, Checks, Updated; a head folds its group",
		render: ItemsTableStory,
		frame: { width: 960, height: 520 },
		argTypes: { state: { control: "select", label: "State", options: ["groups", "folded", "empty"] } },
		args: { state: "groups" },
		presets: { Groups: {}, Folded: { state: "folded" }, Empty: { state: "empty" } },
	}),
];
