import { defineStory, type Story } from "../story.ts";
import RemovedRowStory from "./RemovedRowStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "RemovedRow",
		title: "RemovedRow",
		section: "controls",
		note: "what is left of a removed list row: one line with Undo and a bar that empties while Undo is offered (10 s); the list collapses it when it ends. Held while pointed at or focused",
		render: RemovedRowStory,
		frame: { width: 640 },
		argTypes: {
			text: { control: "text" },
			icon: { control: "select", options: ["trash", "archive", "check"] },
			ms: { control: "number", min: 1000, max: 60000, step: 1000, label: "Undo offered for (ms)" },
			still: { control: "boolean", label: "Reduced motion" },
		},
		args: { text: `"Keep folder structure when exporting" deleted`, icon: "trash-2", ms: 10000, still: false },
		presets: {
			Deleted: {},
			Archived: { text: `"Keep folder structure when exporting" archived`, icon: "archive" },
			"Marked done": { text: `"Keep folder structure when exporting" marked done`, icon: "check" },
			"Long title": { text: `"When I export a folder with nested subfolders, every asset ends up flat in one zip and the folder names are lost" deleted` },
			"Reduced motion": { still: true },
		},
	}),
];

export default stories;
