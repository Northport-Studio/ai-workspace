import { defineStory, type Story } from "../story.ts";
import ContextMenuStory from "./ContextMenuStory.svelte";

const section = "menus";

const stories: Story[] = [
	defineStory({
		component: "ContextMenu",
		title: "ContextMenu",
		section,
		note: "right click, Shift+F10 or the Menu key; arrows, Home/End and type-ahead inside; Escape closes the top layer and gives focus back",
		render: ContextMenuStory,
		argTypes: {
			headings: { control: "boolean", label: "Heading" },
			danger: { control: "boolean", label: "Danger row" },
			disabled: { control: "boolean", label: "Rename disabled" },
		},
		args: { headings: true, danger: true, disabled: false },
		presets: { Default: {}, Plain: { headings: false, danger: false }, "With disabled": { disabled: true } },
	}),
];

export default stories;
