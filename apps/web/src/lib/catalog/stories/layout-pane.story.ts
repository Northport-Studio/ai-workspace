import { defineStory, type Story } from "../story.ts";
import LayoutPaneStory from "./LayoutPaneStory.svelte";

const section = "layout";

const stories: Story[] = [
	defineStory({
		component: "Resize",
		title: "Resize",
		section,
		note: "drag the line; arrows nudge 8px, Shift+arrows 40px, Home/End go to min/max, Enter or a double click resets",
		render: LayoutPaneStory,
		argTypes: { orientation: { control: "select", options: ["vertical", "horizontal"] } },
		args: { kind: "Resize", orientation: "vertical" },
		presets: { Vertical: {}, Horizontal: { orientation: "horizontal" } },
	}),
	defineStory({
		component: "SplitView",
		title: "SplitView",
		section,
		note: "two panes and a Resize between them; F6 and Shift+F6 move focus from pane to pane",
		render: LayoutPaneStory,
		argTypes: { direction: { control: "select", options: ["row", "col"] } },
		args: { kind: "SplitView", direction: "row" },
		presets: { Row: {}, Column: { direction: "col" } },
	}),
	defineStory({
		component: "BottomPanel",
		title: "BottomPanel",
		section,
		note: "tabs with counts, a resize edge on top, maximize and close",
		render: LayoutPaneStory,
		argTypes: { open: { control: "boolean" }, maximized: { control: "boolean" } },
		args: { kind: "BottomPanel", open: true, maximized: false },
		presets: { Open: {}, Maximized: { maximized: true }, Closed: { open: false } },
	}),
	defineStory({
		component: "RightPanel",
		title: "RightPanel",
		section,
		note: "a tabbed side panel with a resize edge on its left; the toggle collapses it to its rail",
		render: LayoutPaneStory,
		argTypes: { open: { control: "boolean" } },
		args: { kind: "RightPanel", open: true },
		presets: { Open: {}, Closed: { open: false } },
	}),
	defineStory({
		component: "Inspector",
		title: "Inspector",
		section,
		note: "collapsible sections of an item's properties",
		render: LayoutPaneStory,
		argTypes: {},
		args: { kind: "Inspector" },
	}),
	defineStory({
		component: "KeyValue",
		title: "KeyValue",
		section,
		note: "key and value rows; an editable value edits in place (Enter saves, Escape cancels)",
		render: LayoutPaneStory,
		argTypes: { layout: { control: "select", options: ["grid", "stack"] } },
		args: { kind: "KeyValue", layout: "grid" },
		presets: { Grid: {}, Stack: { layout: "stack" } },
	}),
	defineStory({
		component: "PhoneShell",
		title: "PhoneShell",
		section,
		note: "a phone's frame: title bar, the page and the tab bar",
		render: LayoutPaneStory,
		argTypes: {},
		args: { kind: "PhoneShell" },
	}),
	defineStory({
		component: "PageShell",
		title: "PageShell",
		section,
		note: "a page in the main area: title, actions and the scrolling body",
		render: LayoutPaneStory,
		argTypes: {},
		args: { kind: "PageShell" },
	}),
];

export default stories;
