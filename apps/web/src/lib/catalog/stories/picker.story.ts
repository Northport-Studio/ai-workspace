import { defineStory } from "../story.ts";
import PickerBarStory from "./PickerBarStory.svelte";

const section = "controls";

/** The pieces of the context dialog (`ContextDialog`): its bar, its rows and the chips of its foot. */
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
];
