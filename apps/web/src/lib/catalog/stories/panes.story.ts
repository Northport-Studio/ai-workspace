import { defineStory, type Story } from "../story.ts";
import PanesStory from "./PanesStory.svelte";

const section = "app";

export default [
	defineStory({
		component: "PaneGrid",
		title: "PaneGrid",
		section,
		render: PanesStory,
		note: "split panes: columns and rows of panes, each with its own tabs, and a line between each two that moves to resize them (by pointer, or arrow keys); a drag holds the lines from further away",
		argTypes: { layout: { control: "select", options: ["two", "three"], label: "Layout" }, dragging: { control: "boolean", label: "While dragging" } },
		args: { kind: "PaneGrid", layout: "two", dragging: false },
		presets: { "Two columns": {}, "A column and two rows": { layout: "three" } },
	}),
	defineStory({
		component: "PaneTabs",
		title: "PaneTabs",
		section,
		render: PanesStory,
		note: "a split pane's tab strip, with the pane's menu under ⋯: Split right, Split down, Close pane, Reset layout; the focused pane's has an accent line",
		argTypes: { focused: { control: "boolean", label: "Focused" }, canSplit: { control: "boolean", label: "Can split" }, canClose: { control: "boolean", label: "Can close" }, menuOpen: { control: "boolean", label: "Menu open" } },
		args: { kind: "PaneTabs", focused: true, canSplit: true, canClose: true, menuOpen: false },
		presets: { Focused: {}, "Not focused": { focused: false }, "Menu open": { menuOpen: true }, "One tab, one pane": { canSplit: false, canClose: false, menuOpen: true } },
	}),
	defineStory({
		component: "PaneDropZone",
		title: "PaneDropZone",
		section,
		render: PanesStory,
		note: "where a drag held over panes lands: a pane's edge (a new column or row) or the line between two panes (a new pane there)",
		argTypes: { zone: { control: "select", options: ["right", "bottom", "between"], label: "Where" }, refused: { control: "boolean", label: "Refused" } },
		args: { kind: "PaneDropZone", zone: "right", refused: false },
		presets: { "New column": {}, "New row": { zone: "bottom" }, "Between two panes": { zone: "between" }, Refused: { refused: true } },
	}),
] satisfies Story[];
