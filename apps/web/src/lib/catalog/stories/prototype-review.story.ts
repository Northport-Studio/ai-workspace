import { defineStory } from "../story.ts";
import PrototypeReviewStory from "./PrototypeReviewStory.svelte";

/* A46, A47: a prototype's review — its comments, the rounds with what each changed, Refine and Implement. */
export default [

	defineStory({
		component: "PrototypeComments",
		title: "PrototypeComments",
		section: "objects",
		note: "the round's comments (A46, A47): each with its number and screen, a press shows it there; Make item, then a link to it; the box at the foot comments on the whole screen",
		render: PrototypeReviewStory,
		frame: { width: 420, height: 640 },
		argTypes: {},
		args: { view: "comments" },
	}),
	defineStory({
		component: "PrototypeRounds",
		title: "PrototypeRounds",
		section: "objects",
		note: "the rounds (A47): each with its screens and open comments; under the one looked at, what it says it changed and left as in the app, and its screens against the round before",
		render: PrototypeReviewStory,
		frame: { width: 420, height: 560 },
		argTypes: {},
		args: { view: "rounds" },
	}),
	defineStory({
		component: "PrototypeAgentPanel",
		title: "PrototypeAgentPanel",
		section: "objects",
		note: "Refine and Implement (A47): an agent's item that makes the next round from the open comments, or builds this round into the app",
		render: PrototypeReviewStory,
		frame: { width: 420, height: 420 },
		argTypes: { view: { control: "select", options: ["agent", "agent-idle"] } },
		args: { view: "agent" },
		presets: { Started: {}, Idle: { view: "agent-idle" } },
	}),
];
