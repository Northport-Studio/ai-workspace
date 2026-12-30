import { defineStory } from "../story.ts";
import PhotosStory from "./PhotosStory.svelte";

export default [
	defineStory({
		component: "PhotosPage",
		title: "PhotosPage",
		section: "data",
		note: "the Photos app (A39, A42): Library, Albums, Shared with a client, Recently deleted; search, kind chips, the size slider and sort; justified rows by day; the bulk bar",
		render: PhotosStory,
		frame: { width: 1280, height: 840 },
		argTypes: { state: { control: "select", options: ["grid", "selected", "shared", "deleted", "empty"] }, phone: { control: "boolean" } },
		args: { state: "grid", phone: false },
		presets: { Grid: {}, Selected: { state: "selected" }, "Shared album": { state: "shared" }, "Recently deleted": { state: "deleted" }, Empty: { state: "empty" }, Phone: { phone: true } },
	}),
];
