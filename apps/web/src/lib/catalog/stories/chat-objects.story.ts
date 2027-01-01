import { AttachmentCard, SharedCard } from "@yard/shared/ui";
import { defineStory, type Story } from "../story.ts";
import ChatHeadStory from "./ChatHeadStory.svelte";
import ChatHoverBarStory from "./ChatHoverBarStory.svelte";
import ChatReactionsStory from "./ChatReactionsStory.svelte";
import ChatThreadSummaryStory from "./ChatThreadSummaryStory.svelte";

// Chat's parts (W36, spec 2.9).
const section = "objects";

const stories: Story[] = [
	defineStory({
		component: "ChannelHead",
		title: "ChannelHead",
		section,
		note: "a conversation's head in Chat: title, description, linked chips, members, who is here, Pinned, Files, ⋯; a client banner when shared",
		render: ChatHeadStory,
		argTypes: {
			title: { control: "text" },
			kind: { control: "select", options: ["channel", "dm", "agent"] },
			description: { control: "text" },
			hue: { control: "range", min: 0, max: 8 },
			linked: { control: "boolean" },
			here: { control: "range", min: 0, max: 4 },
			pinned: { control: "range", min: 0, max: 9 },
			client: { control: "boolean" },
			phone: { control: "boolean", label: "Back button" },
		},
		args: { title: "# shed", kind: "channel", description: "The shed build: parts, dates, who does what", hue: 3, linked: true, here: 2, pinned: 2, client: false, phone: false },
		presets: {
			"Project channel": {},
			"With client": { client: true },
			"Org channel": { title: "# general", hue: 0, linked: false, description: "Everyone at Northport" },
			DM: { title: "Hannah Lee", kind: "dm", hue: 0, linked: false, description: "", pinned: 0 },
			Agent: { title: "Claude · Henrik's Max", kind: "agent", hue: 0, linked: false, description: "", here: 0, pinned: 0 },
			Phone: { phone: true },
		},
	}),
	defineStory({
		component: "MessageHoverBar",
		title: "MessageHoverBar",
		section,
		note: "a Chat line's actions on hover: React, Reply in thread, Ask agent about this, Link to an object, Make an item, ⋯ (Copy link, Pin, Mark unread, Edit, Delete)",
		render: ChatHoverBarStory,
		argTypes: { mine: { control: "boolean", label: "My message" }, pinned: { control: "boolean" } },
		args: { mine: false, pinned: false },
		presets: { Default: {}, Mine: { mine: true }, Pinned: { pinned: true } },
	}),
	defineStory({
		component: "ReactionBar",
		title: "ReactionBar",
		section,
		render: ChatReactionsStory,
		argTypes: { count: { control: "range", min: 1, max: 3 }, mine: { control: "boolean", label: "Mine on the first" } },
		args: { count: 3, mine: true },
		presets: { Default: {}, One: { count: 1, mine: false } },
	}),
	defineStory({
		component: "ThreadSummary",
		title: "ThreadSummary",
		section,
		render: ChatThreadSummaryStory,
		argTypes: { replies: { control: "range", min: 1, max: 24 }, last: { control: "text" }, open: { control: "boolean" } },
		args: { replies: 4, last: "11:20", open: false },
		presets: { Default: {}, One: { replies: 1 }, Open: { open: true } },
	}),
	defineStory({
		component: "AttachmentCard",
		title: "AttachmentCard",
		section,
		render: AttachmentCard,
		argTypes: { name: { control: "text" }, size: { control: "text" }, kind: { control: "select", options: ["file", "image", "video"] }, download: { control: "boolean" } },
		args: { name: "roof-drain-quote.pdf", size: "240 KB", kind: "file", download: true },
		presets: { File: {}, Sheet: { name: "parts-list.xlsx", size: "18 KB" } },
	}),
	defineStory({
		component: "SharedCard",
		title: "SharedCard",
		section,
		render: SharedCard,
		argTypes: { from: { control: "text" }, title: { control: "text" }, summary: { control: "text" } },
		args: { from: "Docs", title: "Shed build plan", summary: "Dates, parts and who does what, week by week." },
		presets: { Doc: {}, Inbox: { from: "Inbox", title: "Quote from Fjord Bikes", summary: "" } },
	}),
];

export default stories;
