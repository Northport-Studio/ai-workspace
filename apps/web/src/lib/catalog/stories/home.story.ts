import { defineStory, type Story } from "../story.ts";
import HomeStory from "./HomeStory.svelte";

/* Home (round 38): the start composer and its bar's pickers, the context chip, the agent menu, and Home's lists. */
const section = "app";

const stories: Story[] = [
	defineStory({
		component: "ComposerPicker",
		title: "ComposerPicker",
		section,
		note: "the start composer's bar: + (files, context, a spec first, an empty project), what it starts, who works on it, the repository and branch, the mic and Start with its options; chips above the text in the one context chip style (kind after the name, an open chip a fill with a strong edge, one that cannot be read marked with a way out); the line under it says what starting does",
		render: HomeStory,
		argTypes: { kind: { control: "select", options: ["Composer", "ComposerPicker", "ResourceChip"], label: "Show" }, look: { control: "select", options: ["empty", "context", "dragging", "new workspace"], label: "Composer state" }, open: { control: "boolean", label: "Picker open" } },
		args: { kind: "Composer", look: "empty", open: false },
		presets: { Empty: {}, "With context": { look: "context" }, "A doc dragged over it": { look: "dragging" }, "New workspace": { look: "new workspace" }, Pickers: { kind: "ComposerPicker" }, "Context chips": { kind: "ResourceChip" } },
	}),
	defineStory({
		component: "AgentMenu",
		title: "AgentMenu",
		section,
		note: "who works on it: a row per agent with its mark and model, ticked when it works on this; Connect for one with no account; the lead agent's models and effort; with two ticked, who does what",
		render: HomeStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, multiple: { control: "boolean", label: "Several agents" } },
		args: { kind: "AgentMenu", open: false, multiple: true },
	}),
	defineStory({
		component: "HomeList",
		title: "HomeList",
		section,
		note: "Home's lists: Needs you (state with its icon, the agent or kind, one action; a doc whose chat asks too), Recent files (open tabs left unfinished first, saying how; kind, with 'opened often', who, when), Start here (a sentence and a button); rows keep their height while loading; a phone stacks the state under the name",
		render: HomeStory,
		argTypes: { list: { control: "select", options: ["needs", "files", "start", "empty"], label: "List" }, loading: { control: "boolean", label: "Loading" } },
		args: { kind: "HomeList", list: "needs", loading: false },
		presets: { "Needs you": {}, "Recent files": { list: "files" }, "Start here": { list: "start" }, Empty: { list: "empty" }, Loading: { loading: true } },
	}),
];

export default stories;
