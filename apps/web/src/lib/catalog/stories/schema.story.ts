import { defineStory } from "../story.ts";
import SchemaBlockStory from "./SchemaBlockStory.svelte";

const samples = ["Salons", "One table", "Empty"];

export default defineStory({
	component: "SchemaBlock",
	title: "SchemaBlock",
	section: "boards",
	note: "a Schema block in a doc or spec (a schema fence in its Markdown): tables, each with field, type, constraints and note per row; keys and references to other tables are tagged; cells edit in place, Add a field and Add a table add empty ones",
	render: SchemaBlockStory,
	surface: "paper",
	argTypes: { sample: { control: "select", options: samples, label: "Tables" }, editable: { control: "boolean", label: "Editable" } },
	args: { sample: "Salons", editable: true },
	presets: { Salons: { sample: "Salons" }, "One table": { sample: "One table" }, Empty: { sample: "Empty" }, "Read-only": { editable: false } },
});
