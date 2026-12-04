import { defineStory } from "../story.ts";
import AttachPickerStory from "./AttachPickerStory.svelte";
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
	defineStory({
		component: "AttachPicker",
		title: "AttachPicker",
		section: "canvas",
		note: "the Linked panel's +: a searchable list of what the workspace has; what is attached already cannot be picked again; opens from the control and closes with Escape",
		render: AttachPickerStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, empty: { control: "boolean", label: "Nothing to attach" }, error: { control: "boolean", label: "Error" } },
		args: { open: false, empty: false, error: false },
		presets: { Default: {}, Empty: { empty: true }, Error: { error: true } },
	}),
];
