import { defineStory } from "../story.ts";
import CanvasesListStory from "./CanvasesListStory.svelte";
import PrototypesStory from "./PrototypesStory.svelte";

export default [
	defineStory({
		component: "PrototypesList",
		title: "PrototypesList",
		section: "objects",
		note: "the Prototypes app (A44): a project's prototypes as tiles, the `.yproto` bundles and the ones still kept on the canvas, with their round, screens and length; a broken manifest says what is wrong",
		render: PrototypesStory,
		frame: { width: 820, height: 600 },
		argTypes: { view: { control: "select", options: ["list", "empty"] } },
		args: { view: "list" },
		presets: { List: {}, Empty: { view: "empty" } },
	}),
	defineStory({
		component: "PrototypePlayer",
		title: "PrototypePlayer",
		section: "objects",
		note: "a prototype's player (A45): the screen at the playhead (an HTML screen runs live in a sandboxed iframe), the bar with its chapters, and the timeline of its screen, voice and music tracks",
		render: PrototypesStory,
		frame: { width: 820, height: 860 },
		argTypes: { view: { control: "select", options: ["player", "selected"] } },
		args: { view: "player" },
		presets: { Player: {}, "Clip selected": { view: "selected" } },
	}),
	defineStory({
		component: "CanvasesList",
		title: "CanvasesList",
		section: "canvas",
		note: "the Canvas app's list (A53): the project's main canvas, then each canvas made in it, who made it and which are view only",
		render: CanvasesListStory,
		frame: { width: 680, height: 360 },
		argTypes: { state: { control: "select", options: ["list", "loading"] } },
		args: { state: "list" },
		presets: { List: {}, Loading: { state: "loading" } },
	}),
];
