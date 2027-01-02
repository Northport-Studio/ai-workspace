import { defineStory, type ArgType, type Story } from "../story.ts";
import ResearchStory from "./ResearchStory.svelte";

// W17: the Research library's screens (step 60).
const section = "data";
const argTypes = {
	screen: { control: "select", options: ["home", "doc", "share", "phone"], label: "Screen" },
	empty: { control: "boolean", label: "Empty library" },
	failed: { control: "boolean", label: "Could not start" },
} satisfies Record<string, ArgType>;

const stories: Story[] = [
	defineStory({
		component: "ResearchHome",
		title: "ResearchHome (Research)",
		section,
		note: "the Research page beside the Docs column's Research section: one box to say what should be researched, what agents are researching now (each opens its chat), and the research there is by topic, with a search",
		render: ResearchStory,
		frame: { width: 1440, height: 900 },
		argTypes,
		args: { screen: "home", empty: false, failed: false },
		presets: { Library: {}, Empty: { empty: true }, "Could not start": { failed: true }, Phone: { screen: "phone" } },
	}),
	defineStory({
		component: "ResearchReader",
		title: "ResearchReader (Research)",
		section,
		note: "a research doc: its topic, the summary, the text with numbered citations, related research as links, and the papers and sources with who wrote each and what it shows; the Research tab beside it (trust, examples, sharing, used by agents, informed)",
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

];

export default stories;
