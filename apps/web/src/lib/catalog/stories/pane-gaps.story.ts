import { defineStory } from "../story.ts";
import PaneGapsStory from "./PaneGapsStory.svelte";

/** Round 3's components Yard lacked (wave 15, review group A). */
export default [
	defineStory({
		component: "ButtonGroup",
		title: "ButtonGroup",
		section: "actions",
		note: "Pane's .p-btngroup: raised buttons joined edge to edge. With a value one choice of several (Day / Week / Month, aria-pressed); without, each is an action (‹ Today ›). Hover a button for its shortcut in the tooltip (data-tip-kbd)",
		render: PaneGapsStory,
		argTypes: { size: { control: "select", options: ["sm", "md", "lg"] } },
		args: { kind: "buttongroup", size: "md" },
		presets: { Default: {}, Small: { size: "sm" } },
	}),
	defineStory({
		component: "LabelTag",
		title: "LabelTag",
		section: "feedback",
		note: "Pane's .p-label-tag: a label people made up, as an outlined pill with a dot in its own colour. A kind or state is a Badge",
		render: PaneGapsStory,
		argTypes: { label: { control: "text" }, color: { control: "text", label: "Colour" } },
		args: { kind: "labeltag", label: "Playtest", color: "" },
		presets: { Default: {} },
	}),
	defineStory({
		component: "FormGrid",
		title: "FormGrid",
		section: "controls",
		note: "Pane's .p-form-grid: fields two to a row (one on a phone), and .p-form-actions under it with Cancel before the one primary",
		render: PaneGapsStory,
		frame: { width: 480 },
		argTypes: {},
		args: { kind: "formgrid" },
		presets: { Default: {} },
	}),
];
