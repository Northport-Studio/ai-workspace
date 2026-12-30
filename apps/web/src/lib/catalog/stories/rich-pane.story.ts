import { defineStory, type Story } from "../story.ts";
import RichPaneStory from "./RichPaneStory.svelte";

const section = "rich";

const stories: Story[] = [
	defineStory({
		component: "EditorToolbar",
		title: "EditorToolbar",
		section,
		note: "one tab stop; arrows move, Home/End jump; a pressed mark is on at the cursor; the block type select and Rich/Source switch sit in it",
		render: RichPaneStory,
		argTypes: {},
		args: { kind: "EditorToolbar" },
	}),
	defineStory({
		component: "BubbleMenu",
		title: "BubbleMenu",
		section,
		note: "floats over a text selection; Mod+K opens the link field, Enter applies it, Escape closes",
		render: RichPaneStory,
		argTypes: {},
		args: { kind: "BubbleMenu" },
	}),
	defineStory({
		component: "SlashMenu",
		title: "SlashMenu",
		section,
		note: "opens on / at the start of a block; the query filters; arrows move, Enter inserts, Escape closes",
		render: RichPaneStory,
		argTypes: { query: { control: "text" } },
		args: { kind: "SlashMenu", query: "" },
		presets: { Open: {}, Filtered: { query: "ta" }, "No match": { query: "zzz" } },
	}),
	defineStory({
		component: "BlockHandle",
		title: "BlockHandle",
		section,
		note: "shows on a hovered block: + adds a block below, the grip drags or opens the block menu",
		render: RichPaneStory,
		argTypes: {},
		args: { kind: "BlockHandle" },
	}),
	defineStory({
		component: "TableControls",
		title: "TableControls",
		section,
		note: "grips on the active row and column open insert and delete; + adds a row or a column",
		render: RichPaneStory,
		argTypes: {},
		args: { kind: "TableControls" },
	}),
	defineStory({
		component: "CanvasGround",
		title: "CanvasGround",
		section,
		note: "dot grid; drag empty ground to select, Space+drag or the wheel pans, Ctrl/Cmd+wheel or +/- zooms, 0 fits; arrows nudge the selection",
		render: RichPaneStory,
		argTypes: {},
		args: { kind: "CanvasGround" },
	}),
	defineStory({
		component: "ImageViewer",
		title: "ImageViewer",
		section,
		note: "inline or as a lightbox with filmstrip; Left/Right page, +/- zoom, 0 fits, 1 is actual size, drag pans when zoomed; a placeholder when there is no src",
		render: RichPaneStory,
		argTypes: {
			lightbox: { control: "boolean" },
			compare: { control: "boolean", label: "Before/after" },
			zoom: { control: "range", min: 0.5, max: 3, step: 0.25 },
		},
		args: { kind: "ImageViewer", lightbox: false, compare: false, zoom: 1 },
		presets: { Inline: {}, Lightbox: { lightbox: true }, Compare: { compare: true }, "Zoomed in": { zoom: 2 } },
	}),
	defineStory({
		component: "MediaPlayer",
		title: "MediaPlayer",
		section,
		note: "Space or K plays, J/L skip 10s, Left/Right 5s, M mutes, C captions, F full screen; chapter ticks and comment markers on the bar",
		render: RichPaneStory,
		argTypes: { media: { control: "select", options: ["video", "audio"], label: "Kind" } },
		args: { kind: "MediaPlayer", media: "video" },
		presets: { Video: {}, Audio: { media: "audio" } },
	}),
];

export default stories;
