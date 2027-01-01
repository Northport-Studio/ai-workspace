import { defineStory } from "../story.ts";
import ChatWebStory from "./ChatWebStory.svelte";

/* W37/W38: the org's Chat with agent DMs, and Chat on a phone (44px rows, back to the list). */
export default [
	defineStory({
		component: "AgentDm",
		title: "Chat",
		section: "app",
		note: "The org's Chat (W38): the list (channels, DMs, Agents with my agent DMs), a channel, a thread, and an agent DM (W37), today's workspace agent chat now in Chat, with History, New, Fork, Second opinion, Clear and Close",
		render: ChatWebStory,
		argTypes: {
			view: { control: "select", options: ["dm", "list", "channel", "thread"], label: "View" },
			phone: { control: "boolean", label: "Phone" },
			working: { control: "boolean", label: "Agent working" },
			search: { control: "text", label: "Search in the channel" },
			action: { control: "select", options: ["none", "insert", "makeItem"], label: "Message action" },
		},
		args: { view: "dm", phone: false, working: false, search: "", action: "none" },
		presets: {
			"Agent DM": {},
			"Channel search": { view: "channel", search: "saturday" },
			"Message, insert into a doc": { view: "channel", action: "insert" },
			"Pull request card, Make item": { view: "channel", action: "makeItem" },
			"Agent DM, working": { working: true },
			"List on a phone": { view: "list", phone: true },
			"Channel on a phone": { view: "channel", phone: true },
			"Thread on a phone": { view: "thread", phone: true },
		},
	}),
];
