import { defineStory } from "../story.ts";
import PrototypesStory from "./PrototypesStory.svelte";

export default [
	defineStory({
		component: "PrototypesList",
		title: "PrototypesList",
		section: "objects",
		note: "the Prototypes app (A44): a project's prototypes as cards with their picture, where each stands, its rounds and screens and when it changed; right-click holds what can be done with one",
		render: PrototypesStory,
		frame: { width: 820, height: 600 },
		argTypes: { view: { control: "select", options: ["list", "empty"] } },
		args: { view: "list" },
		presets: { List: {}, Empty: { view: "empty" } },
	}),
	defineStory({
		component: "PrototypeViewer",
		title: "PrototypeViewer",
		section: "objects",
		note: "a prototype's viewer (A45): the screen on its stage (drag to move, wheel to zoom, the comments' pins and areas on it), one row of controls and the round's items; in Comment mode a click pins and a drag marks an area",
		render: PrototypesStory,
		frame: { width: 820, height: 660 },
		argTypes: { view: { control: "select", options: ["viewer", "commenting"] } },
		args: { view: "viewer" },
		presets: { Viewer: {}, Commenting: { view: "commenting" } },
	}),
];
