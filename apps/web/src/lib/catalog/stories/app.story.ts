import { defineStory } from "../story.ts";
import SidebarCustomizeStory from "./SidebarCustomizeStory.svelte";

export default [
	defineStory({
		component: "SidebarCustomizeDialog",
		title: "SidebarCustomizeDialog",
		section: "app",
		note: "choose which places and content kinds the sidebar shows",
		render: SidebarCustomizeStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, hideFirst: { control: "boolean", label: "First row hidden" } },
		args: { open: false, hideFirst: false },
		presets: { "All shown": {}, "One hidden": { hideFirst: true } },
	}),
];
