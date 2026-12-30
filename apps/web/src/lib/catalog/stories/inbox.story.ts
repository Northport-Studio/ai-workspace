import { defineStory } from "../story.ts";
import InboxPartsStory from "./InboxPartsStory.svelte";

/** The parts are cards and rows: as wide as the inbox's reading pane, as tall as they are. */
const frame = { width: 760 };

export default [
	defineStory({
		component: "InboxRow",
		title: "InboxRow",
		section: "collections",
		note: "an Inbox thread in the list (W31): an agent's question with its answers inline, a person's mail picked for the bulk bar, a failed CI run",
		render: InboxPartsStory,
		frame,
		argTypes: { unread: { control: "boolean" } },
		args: { part: "row", unread: true },
		presets: { Unread: {}, Read: { unread: false } },
	}),
	defineStory({ component: "ThreadInfo", title: "ThreadInfo", section: "collections", note: "the open thread's card: source, status, fields, links and the offers to take", render: InboxPartsStory, frame, argTypes: {}, args: { part: "thread" }, presets: { Question: {} } }),
	defineStory({ component: "Letter", title: "Letter", section: "collections", note: "a mail in a thread, open or folded", render: InboxPartsStory, frame, argTypes: {}, args: { part: "letter" }, presets: { Open: {} } }),
	defineStory({ component: "RuleRow", title: "RuleRow", section: "collections", note: "a rule on Sources and rules (W33): when, then, on or off, move", render: InboxPartsStory, frame, argTypes: {}, args: { part: "rule" }, presets: { Rules: {} } }),
	defineStory({
		component: "RuleEditor",
		title: "RuleEditor",
		section: "collections",
		note: "a rule's editor with its test on the inbox's threads: Matches 2 of 40",
		render: InboxPartsStory,
		frame: { width: 640, height: 760 },
		argTypes: { tested: { control: "boolean" } },
		args: { part: "editor", tested: true },
		presets: { Tested: {}, Untested: { tested: false } },
	}),
];
