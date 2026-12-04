import { defineStory } from "../story.ts";
import ProposalCardStory from "./ProposalCardStory.svelte";

export default [
	defineStory({
		component: "ProposalCard",
		title: "ProposalCard",
		section: "app",
		note: "an agent's proposal in a conversation: a project with its repository, checkout, branch, context, cycle, task, reviewers and account (Start project / Edit… / Cancel; nothing is made before Start project), what the last change asked in its thread did, and once started a live reference with Open and Open beside; a suggested change to someone else's project that only its owner approves (four choices) or declines, with Undo once applied",
		render: ProposalCardStory,
		frame: { width: 560 },
		argTypes: {
			kind: { control: "select", options: ["project", "change"], label: "Kind" },
			state: { control: "select", options: ["proposed", "confirmed", "applied", "cancelled", "declined"], label: "State" },
			changed: { control: "boolean", label: "Changed in its thread" },
			owner: { control: "boolean", label: "Viewer owns the project" },
			byRule: { control: "boolean", label: "Applied by a rule" },
			editing: { control: "boolean", label: "Editing" },
			approveOpen: { control: "boolean", label: "Approve menu open" },
		},
		args: { kind: "project", state: "proposed", changed: false, owner: false, byRule: false, editing: false, approveOpen: false },
		presets: {
			Proposed: {},
			Changed: { changed: true },
			Editing: { editing: true },
			Started: { state: "confirmed" },
			Cancelled: { state: "cancelled" },
			"Change, owner": { kind: "change", owner: true },
			"Approve menu": { kind: "change", owner: true, approveOpen: true },
			"Change, someone else": { kind: "change" },
			"Applied by rule": { kind: "change", state: "applied", owner: true, byRule: true },
		},
	}),
];
