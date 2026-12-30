import { Switch } from "@yard/shared/ui";
import { defineStory } from "../story.ts";
import InputsInlineEditStory from "./InputsInlineEditStory.svelte";
import InputsRadioStory from "./InputsRadioStory.svelte";
import InputsSearchStory from "./InputsSearchStory.svelte";
import InputsSliderStory from "./InputsSliderStory.svelte";

const section = "inputs";

export default [
	defineStory({
		component: "SearchField",
		title: "SearchField",
		section,
		note: "search with filter tokens: Backspace in the empty field takes the last token off, Escape clears the text",
		render: InputsSearchStory,
		frame: { width: 420 },
		argTypes: { value: { control: "text" }, tokens: { control: "boolean", label: "Filter tokens" }, shortcut: { control: "text" }, large: { control: "boolean", label: "Large" }, focus: { control: "boolean", label: "Draw focus" } },
		args: { value: "", tokens: true, shortcut: "⌘K", large: false, focus: false },
		presets: { Tokens: {}, Plain: { tokens: false }, Typed: { value: "login", tokens: false }, Focus: { focus: true }, Large: { large: true, tokens: false } },
	}),
	defineStory({
		component: "RadioGroup",
		title: "RadioGroup",
		section,
		note: "one Tab stop on the chosen radio; arrows move and choose, wrapping at the ends and stepping over disabled ones",
		render: InputsRadioStory,
		frame: { width: 420 },
		argTypes: { value: { control: "select", options: ["private", "team", "public"] }, row: { control: "boolean", label: "Row" }, subs: { control: "boolean", label: "Second lines" }, disabled: { control: "boolean" } },
		args: { kind: "group", value: "team", row: false, subs: true, disabled: false },
		presets: { Column: {}, Row: { row: true, subs: false }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "Radio",
		title: "Radio",
		section,
		note: "one radio, a native input under Pane's .p-dot; put several in a RadioGroup",
		render: InputsRadioStory,
		argTypes: { value: { control: "select", options: ["team", "private"], label: "Group value" }, subs: { control: "boolean", label: "Second line" }, disabled: { control: "boolean" }, focus: { control: "boolean", label: "Draw focus" } },
		args: { kind: "single", value: "team", subs: true, disabled: false, focus: false },
		presets: { On: {}, Off: { value: "private" }, Focus: { focus: true }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "Slider",
		title: "Slider",
		section,
		note: "arrows one step, Shift+arrows and PageUp/PageDown ten, Home/End the ends; onchange while moving, oncommit on release",
		render: InputsSliderStory,
		frame: { width: 320 },
		argTypes: { value: { control: "range", min: 0, max: 100, step: 5 }, step: { control: "number" }, percent: { control: "boolean", label: "Format as %" }, ticks: { control: "boolean" }, disabled: { control: "boolean" } },
		args: { value: 40, step: 5, percent: true, ticks: true, disabled: false },
		presets: { Default: {}, Plain: { percent: false, ticks: false }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "InlineEdit",
		title: "InlineEdit",
		section,
		note: "text that turns into an input in place: Enter or F2 (or a click) starts, Enter commits (Mod+Enter when multiline), Esc cancels, leaving commits",
		render: InputsInlineEditStory,
		frame: { width: 420 },
		argTypes: {
			value: { control: "text" },
			multiline: { control: "boolean" },
			required: { control: "boolean", label: "Must not be empty" },
			slow: { control: "boolean", label: "Slow save" },
			disabled: { control: "boolean" },
			draw: { control: "select", options: ["", "hover", "focus", "editing", "saving", "error"], label: "Draw state" },
		},
		args: { value: "Q3 roadmap", multiline: false, required: true, slow: false, disabled: false, draw: "" },
		presets: { Idle: {}, Empty: { value: "" }, Editing: { draw: "editing" }, Saving: { draw: "saving" }, Error: { draw: "error" }, Multiline: { multiline: true, value: "A short description of the project." } },
	}),
	defineStory({
		component: "Switch",
		title: "Switch",
		section,
		note: "Pane's name for Toggle (the same component): an on/off setting that applies at once",
		render: Switch,
		argTypes: { label: { control: "text" }, checked: { control: "boolean" }, disabled: { control: "boolean" }, show: { control: "select", options: ["", "hover", "focus"], label: "Draw state" } },
		args: { label: "Auto-merge", checked: true, disabled: false, show: "" },
		presets: { On: {}, Off: { checked: false }, Focus: { show: "focus" }, Disabled: { disabled: true } },
	}),
];
