import { defineStory, type Story } from "../story.ts";
import DataGridStory from "./DataGridStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "DataGrid",
		title: "DataGrid",
		section: "data",
		note: "virtual rows; drag a header edge to resize, drag a header to reorder, double-click to pin; arrows move the cell, Enter or F2 edits, Escape cancels, Space selects, Shift+click adds a sort key",
		render: DataGridStory,
		argTypes: {
			rows: { control: "number", label: "Rows" },
			editable: { control: "boolean", label: "Editable" },
			pinned: { control: "boolean", label: "Pin name" },
		},
		args: { rows: 200, editable: true, pinned: true },
		presets: { Default: {}, "10k rows": { rows: 10000 }, "Read only": { editable: false }, Empty: { rows: 0 } },
	}),
];

export default stories;
