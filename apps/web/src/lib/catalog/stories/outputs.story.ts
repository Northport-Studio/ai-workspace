import { defineStory } from "../story.ts";
import OutputsPartsStory from "./OutputsPartsStory.svelte";

// W13: an item's Outputs tab: the agent's report, screenshot sets and their compare dialog, a recording with comments
// at times in it, and Capture (a screenshot of the page or the display, or a recording of the page).
const section = "stats";

export default [
	defineStory({
		component: "OutputReport",
		title: "OutputReport",
		section,
		note: "the report the agent wrote (.yard/report.md): folds when long, its follow-ups become items",
		render: OutputsPartsStory,
		surface: "paper",
		argTypes: { phase: { control: "select", label: "State", options: ["read", "loading", "error"] }, long: { control: "boolean", label: "Long" } },
		args: { kind: "OutputReport", phase: "read", long: false },
		presets: { Report: {}, Long: { long: true }, Loading: { phase: "loading" }, Failed: { phase: "error" } },
	}),
	defineStory({
		component: "OutputScreenshots",
		title: "OutputScreenshots",
		section,
		note: "the item's screenshots in sets: before and after, versions; the rest wait for Show all",
		render: OutputsPartsStory,
		surface: "paper",
		argTypes: {},
		args: { kind: "OutputScreenshots" },
		presets: { Sets: {} },
	}),
	defineStory({
		component: "OutputCompare",
		title: "OutputCompare",
		section,
		note: "a set's pictures side by side, or one over the other with a split",
		render: OutputsPartsStory,
		surface: "paper",
		// 1040: the catalog's preview box is about 1090 wide at 1440; a wider frame cut the dialog's right edge.
		frame: { width: 1040, height: 800 },
		argTypes: {},
		args: { kind: "OutputCompare" },
		presets: { Compare: {} },
	}),
	defineStory({
		component: "RecordingCard",
		title: "RecordingCard",
		section,
		note: "a recording of the page (yard-shot --record, WebM) with comments at times: a mark on the bar, Comment at m:ss",
		render: OutputsPartsStory,
		surface: "paper",
		argTypes: {},
		args: { kind: "RecordingCard" },
		presets: { Comments: {} },
	}),
	defineStory({
		component: "CapturePopover",
		title: "CapturePopover",
		section,
		note: "Capture: a screenshot of a page or the display, or a recording of the page for some seconds",
		render: OutputsPartsStory,
		surface: "paper",
		frame: { width: 560, height: 480 },
		argTypes: {},
		args: { kind: "CapturePopover" },
		presets: { Open: {} },
	}),
];
