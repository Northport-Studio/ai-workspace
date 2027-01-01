import { defineStory, type Story } from "../story.ts";
import GroundStory from "./GroundStory.svelte";

const bool = (label: string) => ({ control: "boolean" as const, label });

const stories: Story[] = [
	defineStory({
		component: "Ground",
		title: "Ground",
		section: "canvas",
		note: "Pane's canvas ground (.p-canvas): the dot grid follows the viewport's zoom and offset; off draws the plain ground; a read-only board forces the not-allowed cursor",
		render: GroundStory,
		argTypes: { grid: bool("Dot grid"), readOnly: bool("Read-only") },
		args: { grid: true, readOnly: false, minimap: true },
		presets: { Default: {}, "No grid": { grid: false }, "Read-only": { readOnly: true } },
	}),
	defineStory({
		component: "Minimap",
		title: "Minimap",
		section: "canvas",
		note: "the board scaled into the corner with the view drawn on it; press or drag to pan there, arrows pan by a tenth of the screen",
		render: GroundStory,
		argTypes: {},
		args: { grid: true, readOnly: false, minimap: true },
		presets: { Default: {} },
	}),
];

export default stories;
