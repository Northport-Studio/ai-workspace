import { defineStory, type ArgType, type Story } from "../story.ts";
import ResearchStory from "./ResearchStory.svelte";

// W17: the Research library's screens (step 60).
const section = "data";
const argTypes = {
	screen: { control: "select", options: ["home", "doc", "share", "request", "org", "phone"], label: "Screen" },
	empty: { control: "boolean", label: "Empty library" },
} satisfies Record<string, ArgType>;

const stories: Story[] = [
	defineStory({
		component: "ResearchLibraryView",
		title: "ResearchLibraryView (Research)",
		section,
		note: "a project's research library beside the Docs column's Research section: the head line, the scope switch, category filters, the docs by layer with depth, sources, last checked (stale in red), relevance and the scope chip; empty, it asks for a first topic",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "home", empty: false },
		presets: { Library: {}, Empty: { empty: true }, Phone: { screen: "phone" } },
	}),
	defineStory({
		component: "ResearchReader",
		title: "ResearchReader (Research)",
		section,
		note: "a research doc: its crumbs, Refresh research, the summary, the Overview / Details / In depth switch over its layered sections with numbered citations and the sources list; the Research tab beside it (trust, examples, sharing, used by agents, informed, related)",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "doc", empty: false },
		presets: { Doc: {} },
	}),
	defineStory({
		component: "ShareResearchDialog",
		title: "ShareResearchDialog (Research)",
		section,
		note: "Share research: only the project, chosen projects (latest or pinned, who can edit) or the whole org (moves it to the org's library), and whether agents may cite it",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "share", empty: false },
		presets: { Share: {} },
	}),
	defineStory({
		component: "ResearchRequestDialog",
		title: "ResearchRequestDialog (Research)",
		section,
		note: "Research a topic: topic, what for, depth with a time estimate, who can use it, allowed sources, the filing the agent picked (Change), keep fresh and build examples",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "request", empty: false },
		presets: { Request: {} },
	}),
	defineStory({
		component: "OrgResearchView",
		title: "OrgResearchView (Research)",
		section,
		note: "the org's research: made in the org and shared by projects, a card per project (uses, made, shares), Shared this week, and every doc with the projects using it and its version state",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "org", empty: false },
		presets: { Org: {} },
	}),
];

export default stories;
