import { defineStory } from "../story.ts";
import SchemaBlockStory from "./SchemaBlockStory.svelte";

const samples = ["Salons", "Long table", "One table", "Empty"];

export default defineStory({
	component: "SchemaBlock",
	title: "SchemaBlock",
	section: "boards",
	note: "a Schema block in a doc or spec (a schema fence in its Markdown): tables, each with field, type, constraints and note per row; keys and references to other tables are tagged; cells edit in place, Add a field and Add a table add empty ones. It starts folded: a table of more than four fields shows three and Show all N fields, the header's Show all opens every table; one table of at most six fields is shown in full",
	render: SchemaBlockStory,
	surface: "paper",
	argTypes: { sample: { control: "select", options: samples, label: "Tables" }, editable: { control: "boolean", label: "Editable" }, expanded: { control: "boolean", label: "Expanded" } },
	args: { sample: "Salons", editable: true, expanded: false },
	presets: {
		Folded: { sample: "Salons" },
		"Folded, long table": { sample: "Long table" },
		Expanded: { sample: "Salons", expanded: true },
		"Small, in full": { sample: "One table" },
		Empty: { sample: "Empty" },
		"Read-only": { editable: false },
	},
});
