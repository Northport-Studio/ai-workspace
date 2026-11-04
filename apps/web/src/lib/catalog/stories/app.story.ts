import { defineStory } from "../story.ts";
import DrawerStory from "./DrawerStory.svelte";
import ExpandShellStory from "./ExpandShellStory.svelte";
import LightboxStory from "./LightboxStory.svelte";
import SidebarCustomizeStory from "./SidebarCustomizeStory.svelte";

export default [
	defineStory({
		component: "SidebarCustomizeDialog",
		title: "SidebarCustomizeDialog",
		section: "app",
		note: "choose which kinds Resources has a chip for, and in which order; Recent always comes first",
		render: SidebarCustomizeStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, hideFirst: { control: "boolean", label: "First row hidden" } },
		args: { open: false, hideFirst: false },
		presets: { "All shown": {}, "One hidden": { hideFirst: true } },
	}),
	defineStory({
		component: "Drawer",
		title: "Drawer",
		section: "app",
		note: "a phone's navigation panel from the left; the scrim, Escape or a pick closes it",
		render: DrawerStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, label: { control: "text" } },
		args: { open: false, label: "Projects" },
		presets: { Projects: {}, Chats: { label: "Chats" } },
		frame: { height: 420 },
	}),
	defineStory({
		component: "ImageLightbox",
		title: "ImageLightbox",
		section: "app",
		note: "the pictures of a reply, a report or a Markdown file, as a prototype shows its screens: strip, arrows, zoom; Escape closes",
		render: LightboxStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, start: { control: "range", min: 0, max: 1, step: 1, label: "First picture" }, canReference: { control: "boolean", label: "Can reference" } },
		args: { open: false, start: 0, canReference: true },
		presets: { First: {}, Second: { start: 1 }, "No reference": { canReference: false } },
		frame: { height: 860 },
	}),
	defineStory({
		component: "ExpandShell",
		title: "ExpandShell",
		section: "canvas",
		note: "the window around an expanded block; full is the variant a narrow screen gets",
		render: ExpandShellStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, variant: { control: "select", options: ["overlay", "full"] }, title: { control: "text" } },
		args: { open: false, variant: "overlay", title: "northport/atlas" },
		presets: { Overlay: {}, Full: { variant: "full" } },
		frame: { height: 520 },
	}),
];
