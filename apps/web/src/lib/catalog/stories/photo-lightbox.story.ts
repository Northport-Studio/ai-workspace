import { defineStory } from "../story.ts";
import PhotoLightboxStory from "./PhotoLightboxStory.svelte";

export default [
	defineStory({
		component: "PhotoLightbox",
		title: "PhotoLightbox",
		section: "data",
		note: "the photo lightbox (A40, A41): name and 12 of 148, Zoom, Rotate, Crop, Favourite, Download, Share, Ask ⌘J, Delete, Close; numbered pins, Prev / Next, the filmstrip; Info, Comments n, History; the crop tool with its presets, Rotate 90°, Straighten, Save as copy or Replace original",
		render: PhotoLightboxStory,
		frame: { width: 1440, height: 840 },
		argTypes: { state: { control: "select", options: ["pins", "pinning", "info", "history", "crop", "saving"] }, phone: { control: "boolean" } },
		args: { state: "pins", phone: false },
		presets: { Pins: {}, "Pin a comment": { state: "pinning" }, Info: { state: "info" }, History: { state: "history" }, "Crop tool": { state: "crop" }, "Saving the edit": { state: "saving" }, Phone: { phone: true } },
	}),
];
