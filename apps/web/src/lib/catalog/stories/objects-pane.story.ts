import { AskButton, BundleName, ProjectTag, YardMark } from "@yard/shared/ui";
import { defineStory, type Story } from "../story.ts";
import AgentMarkStory from "./AgentMarkStory.svelte";
import ModelPickerStory from "./ModelPickerStory.svelte";
import ObjectChipStory from "./ObjectChipStory.svelte";
import RunCardStory from "./RunCardStory.svelte";

const section = "objects";
const OBJECT_TYPES = ["issue", "doc", "file", "folder", "message", "channel", "prototype", "screen", "person", "agent", "run", "branch", "paragraph", "test", "canvas", "flow", "app", "photo"];
const AGENTS = ["claude", "codex", "cursor", "grok", "zed"];

const stories: Story[] = [
	defineStory({
		component: "ObjectChip",
		title: "ObjectChip",
		section,
		note: "a linked object; state says when it is deleted, out of reach, archived or loading",
		render: ObjectChipStory,
		argTypes: {
			type: { control: "select", options: OBJECT_TYPES },
			id: { control: "text" },
			title: { control: "text" },
			state: { control: "select", options: ["ok", "missing", "no-access", "archived", "loading"] },
			project: { control: "text", label: "Other project" },
			hue: { control: "range", min: 1, max: 8 },
			selected: { control: "boolean" },
			removable: { control: "boolean" },
			show: { control: "select", options: ["", "hover", "pressed", "focus"] },
			size: { control: "select", options: ["md", "lg"] },
			dragging: { control: "boolean", label: "Being dragged" },
		},
		args: { type: "issue", id: "YRD-128", title: "Fix the sync badge", state: "ok", project: "", hue: 3, selected: false, removable: false, show: "", size: "md", dragging: false },
		presets: {
			Default: {},
			"Other project": { project: "OPS", hue: 5 },
			Missing: { state: "missing" },
			"No access": { state: "no-access" },
			Archived: { state: "archived" },
			Loading: { state: "loading", id: "" },
			Removable: { removable: true, type: "doc", id: "", title: "Launch plan" },
			Large: { size: "lg" },
			Dragging: { size: "lg", dragging: true },
			Agent: { type: "agent", id: "", title: "Claude" },
			Folder: { type: "folder", id: "", title: "assets/logo" },
			Channel: { type: "channel", id: "", title: "design" },
			Branch: { type: "branch", id: "", title: "fix/sync-badge" },
			Paragraph: { type: "paragraph", id: "", title: "Launch plan ¶ Rollout" },
			Screen: { type: "screen", id: "", title: "Checkout · Payment" },
		},
	}),
	defineStory({
		component: "ProjectTag",
		title: "ProjectTag",
		section,
		render: ProjectTag,
		argTypes: { key: { control: "text" }, hue: { control: "range", min: 1, max: 8 }, name: { control: "text" } },
		args: { key: "YRD", hue: 3, name: "Yard" },
		presets: { Default: {}, Ops: { key: "OPS", hue: 6, name: "Operations" } },
	}),
	defineStory({
		component: "BundleName",
		title: "BundleName",
		section,
		render: BundleName,
		argTypes: { type: { control: "select", options: ["doc", "proto", "item", "flow"] }, name: { control: "text" } },
		args: { type: "doc", name: "Launch plan" },
		presets: { Doc: {}, Prototype: { type: "proto", name: "Checkout" }, Item: { type: "item", name: "YRD-128" }, Flow: { type: "flow", name: "Release" } },
	}),
	defineStory({
		component: "AgentMark",
		title: "AgentMark",
		section,
		note: "built from the agent catalog's data; an agent it does not know (zed) gets a label hue from its id",
		render: AgentMarkStory,
		argTypes: { agent: { control: "select", options: AGENTS }, size: { control: "select", options: ["sm", "md", "lg", "xl"] } },
		args: { agent: "claude", size: "lg" },
		presets: { Claude: {}, Codex: { agent: "codex" }, Cursor: { agent: "cursor" }, Grok: { agent: "grok" }, Unknown: { agent: "zed" } },
	}),
	defineStory({
		component: "RunCard",
		title: "RunCard",
		section,
		render: RunCardStory,
		argTypes: {
			agent: { control: "select", options: AGENTS },
			title: { control: "text" },
			status: { control: "select", options: ["running", "done", "failed", "waiting"] },
			sub: { control: "text" },
			steps: { control: "boolean" },
		},
		args: { agent: "claude", title: "Fix the date parser", status: "running", sub: "2 min", steps: true },
		presets: { Running: {}, Done: { status: "done" }, Failed: { status: "failed", agent: "codex" }, Waiting: { status: "waiting", steps: false } },
	}),
	defineStory({
		component: "ModelPicker",
		title: "ModelPicker",
		section,
		note: "choices grouped by account; the caller holds the value",
		render: ModelPickerStory,
		argTypes: { showAccount: { control: "boolean", label: "Account on the button" } },
		args: { kind: "picker", showAccount: false, primary: false },
		presets: { Default: {}, "With account": { showAccount: true } },
	}),
	defineStory({
		component: "StartWork",
		title: "StartWork",
		section,
		note: "the button starts; the caret picks another agent or account",
		render: ModelPickerStory,
		argTypes: { primary: { control: "boolean" } },
		args: { kind: "start", showAccount: false, primary: false },
		presets: { Default: {}, Primary: { primary: true } },
	}),
	defineStory({
		component: "AskButton",
		title: "AskButton",
		section,
		note: "Cmd or Ctrl+J presses it from anywhere",
		render: AskButton,
		argTypes: { agent: { control: "select", options: AGENTS }, label: { control: "text" }, pressed: { control: "boolean" } },
		args: { agent: "claude", label: "", pressed: false },
		presets: { Default: {}, Pressed: { pressed: true }, Codex: { agent: "codex" } },
	}),
	defineStory({
		component: "YardMark",
		title: "YardMark",
		section,
		note: "the design system's name for Logo",
		render: YardMark,
		argTypes: { markOnly: { control: "boolean" }, size: { control: "range", min: 16, max: 64 } },
		args: { markOnly: false, size: 24 },
		presets: { Wordmark: {}, "Mark only": { markOnly: true } },
	}),
];

export default stories;
