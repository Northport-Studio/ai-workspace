import { defineStory } from "../story.ts";
import ListTableStory from "./ListTableStory.svelte";

const section = "navigation";
const argTypes = {
	kind: { control: "select" as const, options: ["files", "projects"] },
	picked: { control: "range" as const, min: 0, max: 5, step: 1, label: "Selected" },
	bar: { control: "boolean" as const, label: "Bulk bar (SelectionBar dock)" },
};

export default [
	defineStory({
		component: "ListTable",
		title: "ListTable",
		section,
		note: "every item of a kind in one table (Files, Projects): a head that selects all and sorts, rows (ListRow with columns) picked with their box, a foot; the bulk bar docked under it (SelectionBar variant dock); a phone keeps each row's name and last cell",
		render: ListTableStory,
		frame: { height: 480 },
		argTypes,
		args: { kind: "files", picked: 2, bar: true },
		presets: { Files: {}, "None selected": { picked: 0 }, Projects: { kind: "projects" } },
	}),
	defineStory({
		component: "ListTableGroup",
		title: "ListTableGroup",
		section,
		note: "a group of a table: a box that selects the group (mixed while some are), the state's icon and word, its count, then its rows as a listbox",
		render: ListTableStory,
		frame: { height: 480 },
		argTypes,
		args: { kind: "projects", picked: 1, bar: true },
		presets: { "Some picked": {}, "Group picked": { picked: 2 }, "None picked": { picked: 0, bar: false } },
	}),
];
