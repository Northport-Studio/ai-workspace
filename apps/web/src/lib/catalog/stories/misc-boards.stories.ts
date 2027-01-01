import { defineStory } from "../story.ts";
import MiscBoards from "./MiscBoards.svelte";

const section = "boards";
const embeds = ["note", "image", "link", "file", "code", "project", "prototype", "linked file", "repo", "doc", "research", "gone", "canvas", "canvas gone", "run", "run failed", "run card", "app", "app crashing"];

export default [
	defineStory({
		component: "DocEmbed",
		title: "DocEmbed",
		section,
		note: "a block placed in a doc: a card of a Cards block (note, image, link), or on its own (file, code excerpt, project, prototype used whole) and typed cards with their tag; a canvas as one row that expands into its quick view",
		render: MiscBoards,
		surface: "deep",
		argTypes: { embed: { control: "select", options: embeds } },
		args: { kind: "DocEmbed", embed: "note" },
		presets: Object.fromEntries(embeds.map((e) => [e, { embed: e }])),
	}),
	defineStory({
		component: "DocQuestion",
		title: "DocQuestion",
		section,
		note: "a question the agent asked in a doc, in the section it is about: the options with a hint, Something else… (Enter answers); read-only",
		render: MiscBoards,
		surface: "deep",
		argTypes: { disabled: { control: "boolean", label: "Read-only" } },
		args: { kind: "DocQuestion", disabled: false },
		presets: { Open: {}, "Read-only": { disabled: true } },
	}),
	defineStory({
		component: "DocAnswered",
		title: "DocAnswered",
		section,
		note: "under a pick written into a doc in place of the agent's question: when, and Change to ask again; read-only without Change",
		render: MiscBoards,
		surface: "deep",
		argTypes: { answerAge: { control: "text", label: "Age" }, canChange: { control: "boolean", label: "Can change" } },
		args: { kind: "DocAnswered", answerAge: "just now", canChange: true },
		presets: { "Can change": {}, "Read-only": { canChange: false, answerAge: "yesterday" } },
	}),
];
