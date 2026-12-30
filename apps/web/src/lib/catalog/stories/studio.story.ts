import { defineStory } from "../story.ts";
import StudioStory from "./StudioStory.svelte";

export default [
	defineStory({
		component: "StudioPage",
		title: "StudioPage",
		section: "app",
		note: "the Studio (O36): Pipeline's two lanes, videos with their outputs, templates, the library and voice, the design brief, with the Studio agent docked",
		render: StudioStory,
		frame: { height: 900 },
		argTypes: {
			page: { control: "select", options: ["pipeline", "videos", "plan", "templates", "library", "brief"] },
			filter: { control: "select", options: ["all", "clips", "music", "graphics", "voice"] },
			open: { control: "boolean" },
			canEdit: { control: "boolean" },
			state: { control: "select", options: ["ready", "empty", "loading"] },
		},
		args: { page: "pipeline", filter: "all", open: false, canEdit: true, state: "ready" },
		presets: {
			Pipeline: {},
			Videos: { page: "videos" },
			"Open video": { page: "videos", open: true },
			Plan: { page: "plan", open: true },
			Templates: { page: "templates" },
			Library: { page: "library" },
			Voice: { page: "library", filter: "voice" },
			"Design brief": { page: "brief" },
			Empty: { state: "empty" },
			"Read only": { canEdit: false },
			Loading: { state: "loading" },
		},
	}),
];
