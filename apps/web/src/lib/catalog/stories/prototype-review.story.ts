import { defineStory } from "../story.ts";
import PrototypeReviewStory from "./PrototypeReviewStory.svelte";

/* A46, A47: a prototype's review — present mode, timecoded comments and pins, Rounds, Changes, Refine and Implement. */
export default [
	defineStory({
		component: "PrototypePresent",
		title: "PrototypePresent",
		section: "objects",
		note: "present mode (A46): the screen full size with its pins, the round's comments beside it, and the scrub with a numbered marker at each comment's moment; Pin then a click on the screen places a pin with its words",
		render: PrototypeReviewStory,
		frame: { width: 820, height: 600 },
		argTypes: { view: { control: "select", options: ["present", "pin"] } },
		args: { view: "present" },
		presets: { Present: {}, "Placing a pin": { view: "pin" } },
	}),
	defineStory({
		component: "PrototypeComments",
		title: "PrototypeComments",
		section: "objects",
		note: "the round's comments (A46, A47): each at its moment (a pin says its screen), in time order; a press jumps the player there; picked ones become items, each linked once made",
		render: PrototypeReviewStory,
		frame: { width: 420, height: 640 },
		argTypes: {},
		args: { view: "comments" },
	}),
	defineStory({
		component: "PrototypeRounds",
		title: "PrototypeRounds",
		section: "objects",
		note: "Rounds and Changes (A47): every round with its screens, length and comments; what a round says it changed and left as in the app, and its screens against the round before",
		render: PrototypeReviewStory,
		frame: { width: 420, height: 560 },
		argTypes: { view: { control: "select", options: ["rounds", "changes"] } },
		args: { view: "rounds" },
		presets: { Rounds: {}, Changes: { view: "changes" } },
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
