import { defineStory } from "../story.ts";
import PickerBarStory from "./PickerBarStory.svelte";
import PickerChipsStory from "./PickerChipsStory.svelte";
import PickerRowStory from "./PickerRowStory.svelte";

const section = "controls";

/** The pieces the block picker (`ContextPickerDialog`) and "Context for this work" (`ContextSelectorDialog`) share. */
export default [
	defineStory({
		component: "PickerBar",
		title: "PickerBar",
		section,
		note: "the search and Selected only filter over a picker's lists",
		render: PickerBarStory,
		frame: { width: 720 },
		argTypes: { placeholder: { control: "text" }, count: { control: "number", min: 0 } },
		args: { placeholder: "Search by name", count: 2 },
		presets: { Blocks: {}, Everything: { placeholder: "Search by name, canvas or path", count: 0 } },
	}),
	defineStory({
		component: "PickerRow",
		title: "PickerRow",
		section,
		note: "a click toggles it; a taken row cannot be picked",
		render: PickerRowStory,
		frame: { width: 640 },
		argTypes: {
			title: { control: "text" },
			kind: { control: "text" },
			where: { control: "text" },
			mode: { control: "select", options: ["button", "checkbox"] },
			picked: { control: "boolean" },
			taken: { control: "boolean", label: "In project" },
		},
		args: { title: "Open questions", kind: "Note", where: "", mode: "button", picked: false, taken: false },
		presets: { Plain: {}, Picked: { picked: true }, "In project": { taken: true }, "With where": { mode: "checkbox", kind: "Repository", title: "atlas", where: "northport/atlas" } },
	}),
	defineStory({
		component: "PickerChips",
		title: "PickerChips",
		section,
		note: "× removes a chip",
		render: PickerChipsStory,
		frame: { width: 640 },
		argTypes: { count: { control: "range", min: 0, max: 4, step: 1 }, empty: { control: "text" } },
		args: { count: 3, empty: "Nothing selected yet. Tick items in a list, or click blocks on a canvas." },
		presets: { Some: {}, Empty: { count: 0 } },
	}),
];
