import { defineStory } from "../story.ts";
import DecisionsBlockStory from "./DecisionsBlockStory.svelte";

const samples = ["Scale", "Moderation", "Empty"];

export default defineStory({
	component: "DecisionsBlock",
	title: "DecisionsBlock",
	section: "boards",
	note: "a Decisions block in a doc (a decisions fence in its Markdown): key, value, state and why per row; cells edit in place, the state tag opens a menu, Add a row adds an open one; open rows are tinted",
	render: DecisionsBlockStory,
	surface: "paper",
	argTypes: { sample: { control: "select", options: samples, label: "Rows" }, editable: { control: "boolean", label: "Editable" } },
	args: { sample: "Scale", editable: true },
	presets: { Scale: { sample: "Scale" }, Moderation: { sample: "Moderation" }, Empty: { sample: "Empty" }, "Read-only": { editable: false } },
});
