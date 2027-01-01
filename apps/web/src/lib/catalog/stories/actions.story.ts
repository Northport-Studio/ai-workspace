import { defineStory } from "../story.ts";
import ActionsStory from "./ActionsStory.svelte";

const section = "actions";
const render = ActionsStory;
const surface = "paper" as const;

export default [
	defineStory({
		component: "ActionBadge",
		title: "ActionBadge",
		section,
		note: "what a step or an action is: Script only (no agent), Agent (in the info colour, wherever it is used), Approval, Action, Wait, If, Notify; always a word",
		render,
		surface,
		argTypes: { badge: { control: "select", options: ["script", "agent", "approval", "action", "wait", "if", "notify"], label: "Kind" }, label: { control: "text", label: "Words instead" } },
		args: { kind: "ActionBadge", badge: "agent", label: "Agent checks text" },
	}),
];
