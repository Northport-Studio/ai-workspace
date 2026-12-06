import { Skeleton } from "@yard/shared/ui";
import { defineStory } from "../story.ts";
import BannerStory from "./BannerStory.svelte";
import ConfirmStory from "./ConfirmStory.svelte";
import ExportMenuStory from "./ExportMenuStory.svelte";
import UseInMenuStory from "./UseInMenuStory.svelte";
import MessageActionsStory from "./MessageActionsStory.svelte";
import KbdStory from "./KbdStory.svelte";
import MenuStory from "./MenuStory.svelte";
import PopoverStory from "./PopoverStory.svelte";
import BulkMenuStory from "./BulkMenuStory.svelte";
import WindowHeaderStory from "./WindowHeaderStory.svelte";

const section = "controls";

export default [
	defineStory({
		component: "Banner",
		title: "Banner",
		section,
		render: BannerStory,
		argTypes: { tone: { control: "select", options: ["info", "amber", "red"] }, text: { control: "text" } },
		args: { tone: "info", text: "This branch is read-only." },
		presets: { Info: {}, Amber: { tone: "amber", text: "Unsaved changes." }, Red: { tone: "red", text: "The push failed." } },
	}),
	defineStory({
		component: "Kbd",
		title: "Kbd",
		section,
		render: KbdStory,
		argTypes: { text: { control: "text" } },
		args: { text: "⌘K" },
		presets: { Command: {}, Escape: { text: "Esc" } },
	}),
	defineStory({
		component: "Skeleton",
		title: "Skeleton",
		section,
		render: Skeleton,
		argTypes: { tone: { control: "select", options: ["dark", "paper"] }, width: { control: "text" } },
		args: { tone: "dark", width: "90%" },
		presets: { Wide: {}, Narrow: { width: "40%" } },
	}),
	defineStory({
		component: "ConfirmDialog",
		title: "ConfirmDialog",
		section,
		note: "opens from the control; confirm or cancel closes it",
		render: ConfirmStory,
		argTypes: {
			open: { control: "action", target: "open", label: "Open" },
			title: { control: "text" },
			body: { control: "text" },
			confirmLabel: { control: "text" },
			tone: { control: "select", options: ["accent", "danger"] },
			busy: { control: "boolean" },
		},
		args: { open: false, title: "Delete project", body: "This removes the project and its branches.", confirmLabel: "Delete project", tone: "danger", busy: false },
		presets: { Danger: {}, Accent: { tone: "accent", title: "Archive project", confirmLabel: "Archive", body: "You can restore it later." } },
	}),
	defineStory({
		component: "Menu",
		title: "Menu",
		section,
		note: "hangs off its button; Escape, a press outside or choosing an item closes it",
		render: MenuStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, width: { control: "range", min: 160, max: 360, step: 20 }, checked: { control: "boolean", label: "First item checked" } },
		args: { open: false, width: 220, checked: false },
		presets: { Plain: {}, Checked: { checked: true } },
	}),
	defineStory({
		component: "BulkMenu",
		title: "BulkMenu",
		section,
		note: "the right-click menu of a row in a selection of several: the selection bar's actions where the pointer is",
		render: BulkMenuStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, count: { control: "range", min: 2, max: 9, step: 1 }, running: { control: "boolean", label: "An action runs" } },
		args: { open: false, count: 3, running: false },
		presets: { Plain: {}, Running: { running: true } },
	}),
	defineStory({
		component: "ExportMenu",
		title: "ExportMenu",
		section,
		note: "over a doc, a note, a Markdown file or a report: its text as .md, or the page as a PDF",
		render: ExportMenuStory,
		argTypes: { variant: { control: "select", options: ["ghost", "secondary"] }, compact: { control: "boolean", label: "Icon only" } },
		args: { variant: "ghost", compact: false },
		presets: { Toolbar: {}, Bordered: { variant: "secondary" }, Compact: { compact: true } },
	}),
	defineStory({
		component: "UseInMenu",
		title: "UseInMenu",
		section,
		note: "on a picture or file in a message: the reader's open projects; choosing one attaches the file there",
		render: UseInMenuStory,
		argTypes: { count: { control: "range", min: 0, max: 5, step: 1, label: "Projects" }, compact: { control: "boolean", label: "Icon only" }, busy: { control: "boolean", label: "Attaching" } },
		args: { count: 3, compact: false, busy: false },
		presets: { Plain: {}, "Over a picture": { compact: true }, "No projects": { count: 0 } },
	}),
	defineStory({
		component: "MessageActions",
		title: "MessageActions",
		section,
		note: "on a hovered message: React, Reply in thread, Use in… (with files), Make a task, Link, Comment and More",
		render: MessageActionsStory,
		argTypes: { mine: { control: "boolean", label: "My message" }, files: { control: "boolean", label: "Has files" }, shown: { control: "boolean", label: "Always shown" } },
		args: { mine: true, files: true, shown: true },
		presets: { Mine: {}, "Someone else's": { mine: false, files: false } },
	}),
	defineStory({
		component: "MessageReactions",
		title: "MessageReactions",
		section,
		note: "under a message: one chip per emoji with its count; pressing one adds or takes back the reader's",
		render: MessageActionsStory,
		argTypes: { mine: { control: "boolean", label: "My message" } },
		args: { mine: true, files: false, shown: false },
		presets: { Default: {} },
	}),
	defineStory({
		component: "Popover",
		title: "Popover",
		section,
		render: PopoverStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, width: { control: "range", min: 200, max: 400, step: 20 }, padding: { control: "select", options: ["0", "8", "12"] } },
		args: { open: false, width: 280, padding: 12 },
		presets: { Form: {}, List: { padding: 8 } },
	}),
	defineStory({
		component: "WindowHeader",
		title: "WindowHeader",
		section,
		render: WindowHeaderStory,
		argTypes: { title: { control: "text" }, subtitle: { control: "text" }, icon: { control: "select", options: ["", "file", "image"] }, tag: { control: "text" }, size: { control: "select", options: ["md", "lg"] }, withTools: { control: "boolean", label: "Tools" } },
		args: { title: "notes.md", subtitle: "development/notes.md · Markdown", icon: "file", tag: "", size: "md", withTools: false },
		presets: { File: {}, Image: { title: "today.png", subtitle: "uploads/", icon: "image", withTools: true }, Block: { title: "northport/atlas", subtitle: "", icon: "", tag: "Repository" }, Phone: { size: "lg" } },
	}),
];
