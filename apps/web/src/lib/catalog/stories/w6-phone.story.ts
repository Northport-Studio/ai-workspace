import { defineStory } from "../story.ts";
import AppPhoneShellStory from "./AppPhoneShellStory.svelte";
import DragToLinkStory from "./DragToLinkStory.svelte";
import W6PartsStory from "./W6PartsStory.svelte";

/** Wave 6's phone shell, inspect, drag-to-link and patterns (F46, F47, F49, F52). */
export default [
	defineStory({
		component: "BottomSheet",
		title: "BottomSheet",
		section: "layout",
		note: "Pane's .p-sheet: rises from the bottom on a phone. Below 640px every Menu and Popover is drawn in one, and the phone's More sheet is one. A tap on the dimmed page or Escape closes it",
		render: W6PartsStory,
		argTypes: { title: { control: "text", label: "Head" } },
		args: { kind: "BottomSheet", title: "SHED-41" },
		presets: { "With a head": {}, "No head": { title: "" } },
	}),
	defineStory({
		component: "DropTarget",
		title: "DropTarget",
		section: "feedback",
		note: "Pane's .p-drop: idle, armed while anything is dragged, over, reject (with the reason). With kind and target it is a zone the shell's drag layer finds (drag-to-link); keyboard drops go through Mod+L Link to…",
		render: W6PartsStory,
		argTypes: { state: { control: "select", options: ["idle", "armed", "over", "reject"] } },
		args: { kind: "DropTarget", state: "over" },
		presets: { Idle: { state: "idle" }, Armed: { state: "armed" }, Over: {}, Reject: { state: "reject" } },
	}),
	defineStory({
		component: "UndoToast",
		title: "UndoToast",
		section: "feedback",
		note: "Pane's undo toast: what was done, Undo, and the timer line (paused on hover). Mod+Z undoes and Mod+Shift+Z redoes through the one Undo system (lib/undo), not the toast",
		render: W6PartsStory,
		argTypes: { message: { control: "text" }, leaving: { control: "boolean" } },
		args: { kind: "UndoToast", message: "Deleted “Q3 roadmap”", leaving: false },
		presets: { Shown: {}, Linked: { message: "Linked 2 files to SHED-41" }, Leaving: { leaving: true } },
	}),
	defineStory({
		component: "ViewRawToggle",
		title: "ViewRawToggle",
		section: "objects",
		note: "View or Raw for an object (Mod+Shift+R): Raw shows its bundle's files read-only in the code editor (lib/patterns/ViewRaw.svelte)",
		render: W6PartsStory,
		argTypes: { raw: { control: "boolean" }, disabled: { control: "boolean" } },
		args: { kind: "ViewRawToggle", raw: false, disabled: false },
		presets: { View: {}, Raw: { raw: true }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "AppPhoneShell",
		title: "Phone shell",
		section: "layout",
		note: "the new shell below 640px (F46): top bar (Back below an app's page, else the sidebar), tabs Home Inbox Items Chat More, the Ask button; the bars step aside on scroll down and while the keyboard is up. More lists the other places and the mods' phone rows. Inspect (⌥I) outlines what mods fill",
		render: AppPhoneShellStory,
		frame: { width: 420, height: 660 },
		argTypes: {
			page: { control: "select", options: ["home", "items", "item"], label: "Page" },
			more: { control: "boolean", label: "More sheet open" },
			inspect: { control: "boolean", label: "Inspect on" },
			hidden: { control: "boolean", label: "Scrolled (bars away)" },
			install: { control: "select", options: ["none", "prompt", "ios"], label: "Add to home screen" },
			tall: { control: "boolean", label: "390 × 844" },
		},
		args: { page: "home", more: false, inspect: false, hidden: false, install: "none", tall: false },
		presets: { Home: {}, "An app's page": { page: "item" }, More: { more: true }, Inspect: { inspect: true }, Scrolled: { page: "items", hidden: true }, "Add to home screen": { install: "prompt" }, "Add to home screen (iPhone)": { install: "ios" } },
	}),
	defineStory({
		component: "DragToLink",
		title: "Drag to link",
		section: "patterns",
		note: "drag anything onto an item, doc or file to link them (F49): the ring and hint on the zone, the ghost with its count; Undo in the toast. Mod+L opens Link to… for the object on screen",
		render: DragToLinkStory,
		argTypes: { phase: { control: "select", options: ["over", "refused", "picker"], label: "Phase" } },
		args: { phase: "over" },
		presets: { Over: {}, Refused: { phase: "refused" }, "Link to… (Mod+L)": { phase: "picker" } },
	}),
];
