import { defineStory } from "../story.ts";
import LinkedPanelStory from "./LinkedPanelStory.svelte";

export default [
	defineStory({
		component: "LinkedPanel",
		title: "LinkedPanel",
		section: "canvas",
		note: "what a doc, task, cycle, file, project or calendar entry links to, what links to it, and what is attached to it, with its comments below; anything dropped on it is attached, attached rows can be detached",
		render: LinkedPanelStory,
		surface: "paper",
		argTypes: { canEdit: { control: "boolean", label: "Can edit" }, dropping: { control: "boolean", label: "Dragging over" }, empty: { control: "boolean", label: "Empty" } },
		args: { canEdit: true, dropping: false, empty: false },
		presets: { Linked: {}, Empty: { empty: true }, Dropping: { dropping: true }, Viewer: { canEdit: false } },
	}),
];
